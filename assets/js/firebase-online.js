/*
 * easyChess multiplayer — Firebase Authentication (anonymous) + Realtime Database.
 * Exposes the same ECOnline interface used by app.js, so board animations and
 * local move grading stay untouched.
 */
(() => {
  'use strict';

  const config = window.EASYCHESS_FIREBASE_CONFIG || {};
  const required = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId'];
  const missing = required.filter(key => !String(config[key] || '').trim());
  const sdk = window.firebase;
  let app = null;
  let auth = null;
  let db = null;
  let identityPromise = null;
  const subscriptions = new Map();
  const disconnectOps = new Map();
  const cleanupTimers = new Map();
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const CODE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

  function configured() {
    return missing.length === 0 && !!sdk && typeof sdk.initializeApp === 'function' &&
      typeof sdk.database === 'function' && typeof sdk.auth === 'function' && !!db && !!auth;
  }

  function configError() {
    if (missing.length) return `Firebase ещё не настроен. Заполни поля ${missing.join(', ')} в assets/js/firebase-config.js.`;
    if (!sdk || typeof sdk.initializeApp !== 'function') return 'Не загрузился Firebase SDK. Проверь интернет или доступ к gstatic.com.';
    return 'Firebase не удалось инициализировать. Проверь конфигурацию проекта и адрес Realtime Database.';
  }

  if (!missing.length && sdk && typeof sdk.initializeApp === 'function') {
    try {
      app = sdk.apps && sdk.apps.length ? sdk.app() : sdk.initializeApp(config);
      auth = sdk.auth(app);
      db = sdk.database(app);
    } catch (error) {
      console.error('easyChess Firebase init:', error);
    }
  }

  function cleanProfile(profile) {
    const source = profile || {};
    return {
      nick: String(source.nick || 'Гость').replace(/[\r\n\t]/g, ' ').trim().slice(0, 16) || 'Гость',
      tag: String(source.tag || '').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 10),
      comment: String(source.comment || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 30)
    };
  }

  function waitForAuthInitialization() {
    return new Promise((resolve, reject) => {
      let unsubscribe = null;
      let completed = false;
      const finish = callback => value => {
        completed = true;
        if (unsubscribe) unsubscribe();
        callback(value);
      };
      unsubscribe = auth.onAuthStateChanged(finish(user => resolve(user || null)), finish(reject));
      // Handles implementations that invoke the initial observer synchronously.
      if (completed && unsubscribe) unsubscribe();
    });
  }

  async function ensureIdentity() {
    if (!configured()) throw new Error(configError());
    if (auth.currentUser) return auth.currentUser.uid;
    if (identityPromise) return identityPromise;
    identityPromise = (async () => {
      try {
        await auth.setPersistence(sdk.auth.Auth.Persistence.LOCAL);
      } catch (error) {
        // Some private browsing modes block persistent storage. In-memory auth still works for this tab.
        console.warn('easyChess Firebase persistence fallback:', error);
      }
      // Wait until Firebase has restored any saved guest session before creating a new one.
      const restoredUser = auth.currentUser || await waitForAuthInitialization();
      if (restoredUser) return restoredUser.uid;
      const credential = await auth.signInAnonymously();
      if (!credential || !credential.user) throw new Error('Firebase не создал гостевую сессию. Проверь Anonymous sign-in.');
      return credential.user.uid;
    })();
    try { return await identityPromise; }
    catch (error) { identityPromise = null; throw error; }
  }

  function makeCode() {
    const bytes = new Uint32Array(3);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.random() * 0xffffffff;
    return CODE_LETTERS[bytes[0] % CODE_LETTERS.length] +
      CODE_LETTERS[bytes[1] % CODE_LETTERS.length] +
      String(bytes[2] % 1000).padStart(3, '0');
  }

  function sortedMoves(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    if (!value || typeof value !== 'object') return [];
    return Object.keys(value)
      .filter(key => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b))
      .map(key => value[key])
      .filter(Boolean);
  }

  function normalizeRoom(code, raw) {
    if (!raw) return null;
    const state = raw.state || {};
    return {
      room_code: code,
      status: raw.status || 'waiting',
      host_profile: raw.hostProfile || null,
      guest_profile: raw.guestProfile || null,
      host_uid: raw.hostUid || null,
      guest_uid: raw.guestUid || null,
      moves: sortedMoves(state.moves),
      fen: state.fen || START_FEN,
      ply: Number(state.ply || 0),
      result: state.result || null,
      updated_at: state.updatedAt || raw.createdAt || null
    };
  }

  async function armDisconnect(code) {
    try {
      const statusOperation = db.ref(`rooms/${code}/status`).onDisconnect();
      const directoryOperation = db.ref(`roomDirectory/${code}`).onDisconnect();
      await statusOperation.set('abandoned');
      await directoryOperation.remove();
      disconnectOps.set(code, [statusOperation, directoryOperation]);
    } catch (error) {
      // The game still works if a browser/network does not support onDisconnect.
      console.warn('easyChess Firebase onDisconnect:', error);
    }
  }

  function scheduleRoomCleanup(code) {
    if (cleanupTimers.has(code)) return;
    const timer = window.setTimeout(() => {
      cleanupTimers.delete(code);
      db.ref(`rooms/${code}`).remove().catch(() => {});
    }, 15000);
    cleanupTimers.set(code, timer);
  }

  async function createRoom(profile) {
    const uid = await ensureIdentity();
    let code = '';
    let claimed = false;

    for (let attempt = 0; attempt < 30; attempt++) {
      code = makeCode();
      const directoryRef = db.ref(`roomDirectory/${code}`);
      const tx = await directoryRef.transaction(current => {
        if (current !== null) return;
        return { hostUid: uid, guestUid: null, status: 'waiting', createdAt: Date.now() };
      }, undefined, false);
      if (tx.committed) { claimed = true; break; }
    }

    if (!claimed) throw new Error('ROOM_CODE_GENERATION_FAILED');

    const room = {
      hostUid: uid,
      guestUid: null,
      hostProfile: cleanProfile(profile),
      guestProfile: null,
      status: 'waiting',
      createdAt: Date.now(),
      state: { fen: START_FEN, moves: {}, ply: 0, turn: 'w', result: null, updatedAt: Date.now() }
    };

    try {
      await db.ref(`rooms/${code}`).set(room);
      await armDisconnect(code);
      return normalizeRoom(code, room);
    } catch (error) {
      await db.ref(`roomDirectory/${code}`).remove().catch(() => {});
      throw error;
    }
  }

  async function joinRoom(rawCode, profile) {
    const uid = await ensureIdentity();
    const code = String(rawCode || '').trim();
    if (!/^[A-Za-z]{2}\d{3}$/.test(code)) throw new Error('INVALID_ROOM_CODE');

    const directoryRef = db.ref(`roomDirectory/${code}`);
    const directorySnapshot = await directoryRef.once('value');
    if (!directorySnapshot.exists()) throw new Error('ROOM_NOT_FOUND');
    const directory = directorySnapshot.val() || {};
    if (directory.hostUid === uid) throw new Error('CANNOT_JOIN_SELF');
    if (directory.status !== 'waiting' || directory.guestUid) throw new Error('ROOM_FULL');

    const claim = await directoryRef.transaction(current => {
      if (!current || current.status !== 'waiting' || current.guestUid || current.hostUid === uid) return;
      return { ...current, guestUid: uid, status: 'playing', joinedAt: Date.now() };
    }, undefined, false);
    if (!claim.committed) throw new Error('ROOM_FULL');

    const roomRef = db.ref(`rooms/${code}`);
    try {
      // The directory claim is a compare-and-set, so only one guest can win a simultaneous join.
      await roomRef.update({
        guestUid: uid,
        guestProfile: cleanProfile(profile),
        status: 'playing'
      });
      const room = await getRoom(code);
      if (!room) throw new Error('ROOM_NOT_FOUND');
      await armDisconnect(code);
      return room;
    } catch (error) {
      await directoryRef.transaction(current => {
        if (!current || current.guestUid !== uid) return;
        const restored = { ...current, guestUid: null, status: 'waiting' };
        delete restored.joinedAt;
        return restored;
      }, undefined, false).catch(() => {});
      throw error;
    }
  }

  async function getRoom(code) {
    await ensureIdentity();
    const snapshot = await db.ref(`rooms/${code}`).once('value');
    if (!snapshot.exists()) throw new Error('ROOM_NOT_FOUND');
    return normalizeRoom(code, snapshot.val());
  }

  async function submitMove(payload) {
    const uid = await ensureIdentity();
    const expectedPly = Number(payload.expectedPly);
    const allMoves = Array.isArray(payload.moves) ? payload.moves : [];
    if (!Number.isInteger(expectedPly) || allMoves.length !== expectedPly + 1) throw new Error('STALE_POSITION');
    const move = allMoves[expectedPly];
    if (!move || !/^[a-h][1-8]$/.test(move.from || '') || !/^[a-h][1-8]$/.test(move.to || '')) {
      throw new Error('INVALID_MOVE_DATA');
    }

    const roomSnapshot = await db.ref(`rooms/${payload.code}`).once('value');
    if (!roomSnapshot.exists()) throw new Error('ROOM_NOT_FOUND');
    const roomBefore = roomSnapshot.val() || {};
    const stateBefore = roomBefore.state || {};
    if (roomBefore.status !== 'playing') throw new Error('ROOM_CLOSED');
    const expectedPlayer = stateBefore.turn === 'w' ? roomBefore.hostUid : roomBefore.guestUid;
    if (expectedPlayer !== uid) throw new Error('NOT_YOUR_TURN');
    if (Number(stateBefore.ply || 0) !== expectedPly) throw new Error('STALE_POSITION');

    const stateRef = db.ref(`rooms/${payload.code}/state`);
    const transaction = await stateRef.transaction(current => {
      if (!current || Number(current.ply || 0) !== expectedPly) return;
      const existingMoves = current.moves && typeof current.moves === 'object' ? current.moves : {};
      if (Object.keys(existingMoves).length !== expectedPly) return;
      const moves = { ...existingMoves };
      moves[String(expectedPly)] = {
        from: move.from,
        to: move.to,
        promotion: move.promotion || null
      };
      const nextPly = expectedPly + 1;
      return {
        fen: String(payload.fen || current.fen || START_FEN),
        moves,
        ply: nextPly,
        turn: nextPly % 2 === 0 ? 'w' : 'b',
        result: payload.finished ? (payload.result || 'draw') : null,
        updatedAt: Date.now()
      };
    }, undefined, false);

    if (!transaction.committed) throw new Error('STALE_POSITION');
    if (payload.finished) {
      await db.ref(`rooms/${payload.code}/status`).set('finished');
    }
    return await getRoom(payload.code);
  }

  async function leaveRoom(code) {
    if (!db || !code) return;
    const uid = auth && auth.currentUser && auth.currentUser.uid;
    if (!uid) return;
    try {
      const pendingDisconnect = disconnectOps.get(code) || [];
      for (const operation of pendingDisconnect) await operation.cancel().catch(() => {});
      disconnectOps.delete(code);
      const roomRef = db.ref(`rooms/${code}`);
      await roomRef.child('status').set('abandoned');
      await db.ref(`roomDirectory/${code}`).remove().catch(() => {});
      // Give the other browser time to receive the abandoned event, then release the room data.
      scheduleRoomCleanup(code);
    } catch (error) {
      console.warn('easyChess Firebase leave room:', error);
    }
  }

  async function subscribe(code, onRow, onStatus) {
    await ensureIdentity();
    await unsubscribe(code);
    const ref = db.ref(`rooms/${code}`);
    let settled = false;
    let timeoutId = null;
    let resolveReady;
    let rejectReady;
    const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    const entry = { ref, handler: null, timer: null };

    entry.handler = snapshot => {
      if (!snapshot.exists()) {
        if (!settled) {
          settled = true;
          if (timeoutId) clearTimeout(timeoutId);
          rejectReady(new Error('ROOM_NOT_FOUND'));
        }
        if (onStatus) onStatus('CLOSED');
        return;
      }
      const row = normalizeRoom(code, snapshot.val());
      if (row.status === 'abandoned') scheduleRoomCleanup(code);
      if (!settled) {
        settled = true;
        if (timeoutId) clearTimeout(timeoutId);
        if (onStatus) onStatus('SUBSCRIBED');
        resolveReady(row);
      }
      if (onRow) onRow(row);
    };

    const errorHandler = error => {
      if (onStatus) onStatus('CHANNEL_ERROR');
      if (!settled) {
        settled = true;
        if (timeoutId) clearTimeout(timeoutId);
        rejectReady(error || new Error('Firebase Realtime Database subscription failed.'));
      }
    };

    timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      rejectReady(new Error('Firebase realtime subscription timed out.'));
    }, 15000);

    subscriptions.set(code, entry);
    ref.on('value', entry.handler, errorHandler);
    return await ready;
  }

  async function unsubscribe(code) {
    const entry = subscriptions.get(code);
    if (!entry) return;
    subscriptions.delete(code);
    try { entry.ref.off('value', entry.handler); } catch (_) {}
  }

  window.ECOnline = {
    configured,
    configError,
    ensureIdentity,
    createRoom,
    joinRoom,
    getRoom,
    submitMove,
    leaveRoom,
    subscribe,
    unsubscribe
  };
})();
