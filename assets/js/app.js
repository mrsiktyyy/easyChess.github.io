// easyChess — UI, board animation, move labels and sound coordination.
// All asset URLs are resolved relative to index.html (works on GitHub Pages subpaths).
const asset = path => new URL(`./assets/${path}`, document.baseURI).href;
const imageCss = path => `url("${asset(path)}")`;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const SND = {
  brilliant: asset('sounds/move-brilliant.mp3'),
  best: asset('sounds/move-best.mp3'),
  good: asset('sounds/move-good.mp3'),
  inaccuracy: asset('sounds/move-inaccuracy.mp3'),
  mistake: asset('sounds/move-mistake.mp3'),
  capture: asset('sounds/capture.mp3'),
  reaction1: asset('sounds/reaction-1.mp3'),
  reaction2: asset('sounds/reaction-2.mp3'),
  reaction3: asset('sounds/reaction-3.mp3')
};

const ICONS = {
  brilliant: 'brilliant.svg',
  best: 'best.svg',
  excellent: 'excellent.svg',
  good: 'good.svg',
  inaccuracy: 'inaccuracy.svg',
  mistake: 'mistake.svg',
  blunder: 'blunder.svg',
  missed_win: 'missed_win.svg',
  book: 'book.svg',
  mate: 'mate.svg'
};

const LABELS = {
  brilliant: 'Блестящий ход',
  best: 'Лучший ход',
  excellent: 'Отличный ход',
  good: 'Хороший ход',
  inaccuracy: 'Неточность',
  mistake: 'Ошибка',
  blunder: 'Сильнейшая ошибка',
  missed_win: 'Упущенная победа',
  book: 'Теоретический ход',
  mate: 'Мат'
};

const SOUND_FOR = {
  brilliant: 'brilliant',
  best: 'best',
  excellent: 'best',
  good: 'good',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  blunder: 'mistake',
  missed_win: 'mistake',
  book: 'best',
  mate: 'best'
};

let S = { nick: `Гость ${1000 + (Math.random() * 9000 | 0)}`, wp: 0, mv: 1, vol: .8, rx: 'r' };
try { Object.assign(S, JSON.parse(localStorage.getItem('ec') || '{}')); } catch (_) {}
S.nick = String(S.nick || 'Гость').trim().slice(0, 16) || 'Гость';
S.wp = Number.isInteger(+S.wp) && +S.wp >= 0 && +S.wp <= 2 ? +S.wp : 0;
S.mv = +S.mv === 0 ? 0 : 1;
S.vol = Number.isFinite(+S.vol) ? Math.max(0, Math.min(1, +S.vol)) : .8;
S.rx = ['0', '1', '2', '3', 'r'].includes(String(S.rx)) ? String(S.rx) : 'r';
const save = () => { try { localStorage.setItem('ec', JSON.stringify(S)); } catch (_) {} };

// ---------- Screen and settings UI ----------
const go = id => $$('.scr').forEach(screen => screen.classList.toggle('on', screen.id === id));
const sheet = (id, on) => $(id).classList.toggle('on', !!on);
$$('[data-close]').forEach(button => {
  button.classList.add('glass', 'btn');
  button.onclick = () => button.closest('.sheetw').classList.remove('on');
});
$$('.sheetw').forEach(wrapper => wrapper.addEventListener('pointerdown', event => {
  if (event.target === wrapper) wrapper.classList.remove('on');
}));
function segment(id, value, onChange) {
  const root = $(id);
  const set = selected => $$(id + ' button').forEach(button => button.classList.toggle('on', button.dataset.v == selected));
  set(value);
  root.onclick = event => {
    const button = event.target.closest('button[data-v]');
    if (!button) return;
    set(button.dataset.v);
    if (onChange) onChange(button.dataset.v);
  };
}

let activeBg = $('#bgA');
let bgRequest = 0;
function wall(index, instant = false) {
  const safeIndex = Math.max(0, Math.min(2, Number(index) || 0));
  const target = activeBg.id === 'bgA' ? $('#bgB') : $('#bgA');
  const previous = activeBg;
  const request = ++bgRequest;
  const path = `backgrounds/background-${safeIndex + 1}.jpg`;
  const preload = new Image();
  const activate = () => {
    if (request !== bgRequest) return;
    target.style.backgroundImage = imageCss(path);
    if (instant) {
      target.classList.add('on');
      previous.classList.remove('on');
    } else {
      requestAnimationFrame(() => {
        target.classList.add('on');
        previous.classList.remove('on');
      });
    }
    activeBg = target;
  };
  preload.onload = activate;
  preload.onerror = activate;
  preload.src = asset(path);
}

function updateGuest() {
  $('#nick').textContent = S.nick;
  $('#av').textContent = S.nick.trim()[0]?.toUpperCase() || 'Г';
  $('#mname').textContent = S.nick;
  $('#mav').textContent = $('#av').textContent;
}
updateGuest();
wall(S.wp, true);
$('.mark').style.background = `${imageCss('pieces/wn.webp')} center/74% no-repeat,linear-gradient(135deg,rgba(255,255,255,.35),rgba(255,255,255,.08))`;
$('.tex').style.backgroundImage = imageCss('backgrounds/board.png');

$('#guest').onclick = () => {
  $('#nIn').value = S.nick;
  sheet('#shNick', true);
  setTimeout(() => $('#nIn').focus(), 300);
};
$('#nOk').onclick = () => {
  S.nick = $('#nIn').value.trim().slice(0, 16) || S.nick;
  save(); updateGuest(); sheet('#shNick', false);
};
$('#nIn').onkeydown = event => { if (event.key === 'Enter') $('#nOk').click(); };
$('#bBot').onclick = () => sheet('#shBot', true);
$('#bSet').onclick = () => sheet('#shSet', true);

let level = 1;
let chosenColor = 'r';
segment('#sLvl', 1, value => level = +value);
segment('#sCol', 'r', value => chosenColor = value);
$('#wps').innerHTML = [0, 1, 2].map(index => `<button type="button" data-i="${index}" aria-label="Обои ${index + 1}"></button>`).join('');
$$('#wps button').forEach(button => {
  button.style.backgroundImage = imageCss(`backgrounds/background-${Number(button.dataset.i) + 1}.jpg`);
});
const updateWallpaperSelection = () => $$('#wps button').forEach(button => button.classList.toggle('on', +button.dataset.i === S.wp));
updateWallpaperSelection();
$('#wps').onclick = event => {
  const button = event.target.closest('button[data-i]');
  if (!button) return;
  S.wp = +button.dataset.i;
  wall(S.wp); updateWallpaperSelection(); save();
};
segment('#sMv', S.mv, value => { S.mv = +value; save(); });
$$('#sRx button').forEach(button => button.classList.toggle('on', button.dataset.v === S.rx));
$('#vol').value = S.vol;
$('#vol').oninput = event => { S.vol = +event.target.value; save(); };

// ---------- Sound queue ----------
let currentAudio = null;
let currentAudioStop = null;
let soundToken = 0;
let soundQueue = Promise.resolve();
function stopSounds() {
  soundToken++;
  if (currentAudioStop) currentAudioStop();
  currentAudioStop = null;
  currentAudio = null;
  soundQueue = Promise.resolve();
}
function enqueueSound(key, token = soundToken, force = false) {
  const job = soundQueue.catch(() => {}).then(() => playSound(key, token, force));
  soundQueue = job.catch(() => {});
  return job;
}
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function playSound(key, token = soundToken, force = false) {
  if (token !== soundToken || (!S.mv && !force) || S.vol <= 0 || !SND[key]) return Promise.resolve();
  return new Promise(resolve => {
    const audio = new Audio(SND[key]);
    audio.volume = S.vol;
    currentAudio = audio;
    let finished = false;
    const timeout = setTimeout(finish, 12000);
    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      audio.removeEventListener('ended', finish);
      audio.removeEventListener('error', finish);
      if (currentAudio === audio) currentAudio = null;
      if (currentAudioStop === stopThisAudio) currentAudioStop = null;
      resolve();
    }
    function stopThisAudio() {
      try { audio.pause(); audio.currentTime = 0; } catch (_) {}
      finish();
    }
    currentAudioStop = stopThisAudio;
    audio.addEventListener('ended', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
    audio.play().catch(finish);
  });
}
function tick() {
  if (!S.mv || S.vol <= 0) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.frequency.value = 230;
    gain.gain.setValueAtTime(.16 * S.vol, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .09);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(); oscillator.stop(now + .1);
    oscillator.onended = () => context.close().catch(() => {});
  } catch (_) {}
}
$('#sRx').onclick = event => {
  const button = event.target.closest('button[data-v]');
  if (!button) return;
  $$('#sRx button').forEach(item => item.classList.toggle('on', item === button));
  S.rx = button.dataset.v; save(); stopSounds();
  if (S.rx !== '0') {
    const index = S.rx === 'r' ? (1 + Math.random() * 3 | 0) : +S.rx;
    enqueueSound(`reaction${index}`, soundToken, true);
  }
};

// ---------- Dedicated chess search worker ----------
let searchWorker = null;
let workerReadyResolver = null;
let workerReadyPromise = new Promise(resolve => { workerReadyResolver = resolve; });
let workerReady = false;
let requestId = 0;
const pendingSearches = new Map();
function startSearchWorker() {
  if (!('Worker' in window)) {
    workerReadyResolver(false);
    return;
  }
  try {
    searchWorker = new Worker(asset('js/analysis-worker.js'));
    searchWorker.onmessage = event => {
      const message = event.data || {};
      if (message.type === 'ready') {
        workerReady = !!message.ok;
        workerReadyResolver(workerReady);
        if (!workerReady) console.error('easyChess analyser:', message.error || 'not ready');
        return;
      }
      if (message.type === 'result') {
        const pending = pendingSearches.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingSearches.delete(message.id);
        pending.resolve(message.ok ? message.result : null);
      }
    };
    searchWorker.onerror = error => {
      console.error('easyChess analysis worker failed:', error);
      workerReady = false;
      workerReadyResolver(false);
      for (const pending of pendingSearches.values()) { clearTimeout(pending.timer); pending.resolve(null); }
      pendingSearches.clear();
    };
  } catch (error) {
    console.error('easyChess could not start analysis worker:', error);
    workerReadyResolver(false);
  }
}
startSearchWorker();
setTimeout(() => { if (!workerReady) workerReadyResolver(false); }, 9000);
async function askSearch(payload) {
  const ready = await workerReadyPromise;
  if (!ready || !searchWorker) return null;
  const id = ++requestId;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      const pending = pendingSearches.get(id);
      if (pending) { pendingSearches.delete(id); pending.resolve(null); }
    }, 12000);
    pendingSearches.set(id, { resolve, timer });
    try {
      searchWorker.postMessage({ ...payload, id });
    } catch (error) {
      clearTimeout(timer);
      pendingSearches.delete(id);
      console.error('easyChess could not send search request:', error);
      resolve(null);
    }
  });
}

// A small curated opening book. A move gets a book mark only if the full preceding
// sequence and the current move match one of these lines; move number alone is not enough.
const BOOK_LINES = [
  'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3',       // Italian Game
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6', // Ruy Lopez
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4',       // Sicilian Defence
  'e2e4 e7e6 d2d4 d7d5 b1c3',               // French Defence
  'e2e4 c7c6 d2d4 d7d5 b1c3',               // Caro-Kann
  'd2d4 d7d5 c2c4 e7e6 b1c3',               // Queen's Gambit
  'd2d4 d7d5 c2c4 c7c6 b1c3',               // Slav Defence
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4',      // King's Indian
  'd2d4 d7d5 c1f4',                         // London System
  'c2c4 e7e5 b1c3 g8f6'                     // English Opening
].map(line => line.split(' '));
function moveUci(move) { return move.from + move.to + (move.promotion || ''); }
function isBookMove(history, move) {
  const prefix = history.map(moveUci);
  const next = moveUci(move);
  return BOOK_LINES.some(line => line.length > prefix.length &&
    prefix.every((item, index) => line[index] === item) && line[prefix.length] === next);
}

function hasSoundSacrifice(fen, playedMove, pv) {
  // A brilliant badge requires an objectively near-best move and a real material offer.
  // The replay checks whether the moved piece is taken in the engine's best continuation.
  if (!pv || pv.length < 2) return false;
  const game = new Chess(fen);
  const first = game.moves({ verbose: true }).find(move => moveUci(move) === playedMove);
  if (!first) return false;
  const movingColor = first.color;
  const movingValue = { p: 100, n: 325, b: 335, r: 500, q: 950, k: 20000 }[first.piece] || 0;
  if (movingValue < 300) return false;
  let trackedSquare = first.to;
  let sacrificed = false;
  const initialOfferSquare = first.to;
  // The analysed PV starts with the player's move. Apply it before replaying
  // the opponent's reply and subsequent moves.
  game.move({ from: first.from, to: first.to, promotion: first.promotion });
  const line = pv.slice(1, 7);
  for (const uci of line) {
    const move = game.moves({ verbose: true }).find(candidate => moveUci(candidate) === uci);
    if (!move) break;
    const capturedSquare = move.flags.includes('e') ? move.to[0] + move.from[1] : move.to;
    if (move.color !== movingColor && capturedSquare === trackedSquare) sacrificed = true;
    if (move.color === movingColor && move.from === trackedSquare) trackedSquare = move.to;
    game.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (sacrificed) break;
  }

  if (sacrificed) return true;

  // Also count a genuine offer if the opponent has a legal capture of the moved piece
  // but the engine's best reply declines it (e.g. because taking it loses immediately).
  const after = new Chess(fen);
  after.move({ from: first.from, to: first.to, promotion: first.promotion });
  return after.moves({ verbose: true }).some(reply => {
    if (!reply.captured) return false;
    const capturedSquare = reply.flags.includes('e') ? reply.to[0] + reply.from[1] : reply.to;
    return capturedSquare === initialOfferSquare;
  });
}

function numericScore(score, mate) {
  if (mate != null) return mate > 0 ? 30000 - Math.abs(mate) * 100 : -30000 + Math.abs(mate) * 100;
  return Number(score) || 0;
}
function winChance(cp) {
  // Convert engine centipawns to a bounded estimate. This avoids treating a 100cp
  // swing in a completely won position as equal to the same swing in a balanced one.
  const safe = Math.max(-2500, Math.min(2500, cp));
  return 100 / (1 + Math.exp(-0.00368208 * safe));
}
function classifyMove(analysis, fenBefore, fenAfter, move, historyBefore) {
  if (!analysis || !Number.isFinite(analysis.depth) || analysis.depth < 4 || analysis.stable !== true) return null;
  const after = new Chess(fenAfter);
  if (after.in_checkmate()) return 'mate';
  // Terminal draws are not assigned ordinary quality badges: a repetition or
  // stalemate can be strategically good or bad depending on the prior position.
  if (after.in_draw() || after.in_stalemate()) return null;
  const before = new Chess(fenBefore);
  if (before.moves().length <= 1) return null; // Forced moves are not praised or punished.

  const bestMate = analysis.bestMate;
  const playedMate = analysis.playedMate;
  const playedUci = moveUci(move);

  // Never call a move a blunder when it still forces mate. Conversely, missing
  // a known forced win is a missed win, not an ordinary centipawn mistake.
  if (bestMate != null && bestMate > 0 && !(playedMate != null && playedMate > 0)) return 'missed_win';
  if (playedMate != null && playedMate > 0 && !(bestMate != null && bestMate > 0)) return 'best';
  if (playedMate != null && playedMate < 0 && !(bestMate != null && bestMate < 0)) return 'blunder';

  const bestScore = numericScore(analysis.bestCp, bestMate);
  const playedScore = numericScore(analysis.playedCp, playedMate);
  const cpLoss = Math.max(0, bestScore - playedScore);
  const chanceLoss = Math.max(0, winChance(bestScore) - winChance(playedScore));

  // A position which is still a forced win is not graded like a lost position
  // merely because the engine found a faster mating line.
  if (bestMate != null && bestMate > 0 && playedMate != null && playedMate > 0) {
    if (analysis.bestMove === playedUci) return 'best';
    return cpLoss <= 350 ? 'excellent' : 'good';
  }

  if (analysis.bestMove === playedUci && cpLoss <= 8) {
    if (hasSoundSacrifice(fenBefore, playedUci, analysis.playedPv)) return 'brilliant';
    return 'best';
  }

  // Score loss is measured by searching the best continuation AND the played
  // move from the same original position at the same completed depth. If a
  // search could not reach depth four, we deliberately show no badge rather
  // than guessing and displaying a misleading blunder.
  if (cpLoss <= 12 && chanceLoss <= 1.2) return 'excellent';
  if (cpLoss <= 35 && chanceLoss <= 3.5) return 'good';
  if (cpLoss <= 75 && chanceLoss <= 7.0) return 'inaccuracy';
  if (cpLoss <= 135 && chanceLoss <= 12.0) return 'mistake';
  return 'blunder';
}

function addMoveBadge(pieceElement, category) {
  const file = ICONS[category];
  if (!file || !pieceElement || !pieceElement.isConnected) return;
  const badge = document.createElement('div');
  badge.className = 'badge';
  badge.style.backgroundImage = imageCss(`icons/${file}`);
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', LABELS[category] || category);
  badge.title = LABELS[category] || category;
  pieceElement.appendChild(badge);
}

// ---------- Game board and preserved movement animations ----------
const boardElement = $('#board');
let gameId = 0;
let game = null;
let pieces = [];
let flipped = 0;
let humanColor = 'w';
let gameOver = false;
let botBusy = false;
let selectedSquare = null;
let targets = [];
let dragState = null;
let latestMoveAnalysis = 0;
let pendingBotTimer = null;
let latestGradePromise = Promise.resolve();

const squareToXY = square => {
  const file = square.charCodeAt(0) - 97;
  const rank = +square[1] - 1;
  return [flipped ? 7 - file : file, flipped ? rank : 7 - rank];
};
const placePiece = (element, square) => {
  const [x, y] = squareToXY(square);
  element.style.transform = `translate(${x * 100}%,${y * 100}%)`;
};
function squareAt(event) {
  const rect = boardElement.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) / rect.width * 8);
  const y = Math.floor((event.clientY - rect.top) / rect.height * 8);
  if (x < 0 || y < 0 || x > 7 || y > 7) return null;
  return 'abcdefgh'[flipped ? 7 - x : x] + (flipped ? y + 1 : 8 - y);
}
function makePieceElement(color, type, square) {
  const element = document.createElement('div');
  element.className = 'pc';
  const image = document.createElement('img');
  image.src = asset(`pieces/${color}${type}.webp`);
  image.alt = `${color === 'w' ? 'Белая' : 'Чёрная'} ${{ k: 'король', q: 'ферзь', r: 'ладья', b: 'слон', n: 'конь', p: 'пешка' }[type] || 'фигура'}`;
  image.draggable = false;
  image.decoding = 'async';
  image.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;pointer-events:none;user-select:none;-webkit-user-drag:none';
  image.addEventListener('error', () => {
    element.title = `Не найден файл фигуры: ${color}${type}.webp`;
    console.error('easyChess: не загружена фигура', image.src);
  });
  element.appendChild(image);
  placePiece(element, square);
  boardElement.appendChild(element);
  return element;
}
function clearBoardDecorations() {
  $$('#board .pc, #board .hl, #board .dot').forEach(element => element.remove());
  pieces = [];
  selectedSquare = null;
  targets = [];
  dragState = null;
}
function newGame() {
  gameId++;
  latestMoveAnalysis++;
  stopSounds();
  if (pendingBotTimer) clearTimeout(pendingBotTimer);
  pendingBotTimer = null;
  gameOver = false;
  botBusy = false;
  $('#end').classList.remove('on');
  $('#think').classList.remove('on');
  clearBoardDecorations();
  game = new Chess();
  humanColor = chosenColor === 'r' ? (Math.random() < .5 ? 'w' : 'b') : chosenColor;
  flipped = humanColor === 'b' ? 1 : 0;

  game.board().forEach((row, rowIndex) => row.forEach((piece, fileIndex) => {
    if (!piece) return;
    const square = 'abcdefgh'[fileIndex] + (8 - rowIndex);
    pieces.push({ color: piece.color, type: piece.type, square, element: makePieceElement(piece.color, piece.type, square) });
  }));
  $('#oname').textContent = 'Бот · ' + ['простой', 'средний', 'сильный'][level];
  $('#oav').textContent = ['♟', '♞', '♛'][level];
  $('#mname').textContent = S.nick;
  $('#mav').textContent = $('#av').textContent;
  if (humanColor === 'b') {
    botBusy = true;
    pendingBotTimer = setTimeout(() => botMove(), 800);
  }
}
function addHighlight(square, kind = '') {
  const element = document.createElement('div');
  element.className = 'hl ' + kind;
  placePiece(element, square);
  boardElement.appendChild(element);
}
function refreshHighlights() {
  $$('#board .hl').forEach(element => element.remove());
  if (selectedSquare) addHighlight(selectedSquare, 'sel');
  const history = game.history({ verbose: true });
  const last = history[history.length - 1];
  if (last) { addHighlight(last.from); addHighlight(last.to); }
  if (game.in_check()) {
    const king = pieces.find(piece => piece.type === 'k' && piece.color === game.turn());
    if (king) addHighlight(king.square, 'chk');
  }
}
function refreshTargets() {
  $$('#board .dot').forEach(element => element.remove());
  targets.forEach(move => {
    const dot = document.createElement('div');
    dot.className = 'dot' + (move.captured ? ' cap' : '');
    placePiece(dot, move.to);
    boardElement.appendChild(dot);
  });
}
function selectSquare(square) {
  selectedSquare = square;
  targets = game.moves({ square, verbose: true });
  refreshHighlights(); refreshTargets();
}
function clearSelection() {
  selectedSquare = null;
  targets = [];
  refreshHighlights(); refreshTargets();
}
const canHumanMove = () => !!game && !gameOver && !botBusy && game.turn() === humanColor;

boardElement.addEventListener('pointerdown', event => {
  if (!canHumanMove()) return;
  const square = squareAt(event);
  if (!square) return;
  if (selectedSquare && targets.some(move => move.to === square)) {
    makeMove(selectedSquare, square);
    return;
  }
  const piece = pieces.find(item => item.square === square);
  if (piece && piece.color === humanColor) {
    selectSquare(square);
    dragState = { piece, startX: event.clientX, startY: event.clientY, moved: false };
    try { boardElement.setPointerCapture(event.pointerId); } catch (_) {}
  } else {
    clearSelection();
  }
});
boardElement.addEventListener('pointermove', event => {
  if (!dragState) return;
  if (!dragState.moved && Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY) < 6) return;
  dragState.moved = true;
  const rect = boardElement.getBoundingClientRect();
  const cell = rect.width / 8;
  dragState.piece.element.classList.add('drag');
  dragState.piece.element.style.transform = `translate(${event.clientX - rect.left - cell / 2}px,${event.clientY - rect.top - cell / 2}px)`;
});
boardElement.addEventListener('pointerup', event => {
  if (!dragState) return;
  const { piece, moved } = dragState;
  dragState = null;
  piece.element.classList.remove('drag');
  const square = squareAt(event);
  if (moved && square && square !== piece.square && targets.some(move => move.to === square)) {
    makeMove(piece.square, square);
  } else {
    placePiece(piece.element, piece.square);
  }
});
boardElement.addEventListener('pointercancel', () => {
  if (!dragState) return;
  const piece = dragState.piece;
  dragState = null;
  piece.element.classList.remove('drag');
  placePiece(piece.element, piece.square);
});

function applyMoveToBoard(move) {
  // En-passant captures the pawn on the adjacent square, not the landing square.
  const capturedSquare = move.flags.includes('e') ? move.to[0] + move.from[1] : move.to;
  if (move.captured) {
    const capturedPiece = pieces.find(piece => piece.square === capturedSquare);
    if (capturedPiece) {
      pieces = pieces.filter(piece => piece !== capturedPiece);
      capturedPiece.element.classList.add('gone');
      setTimeout(() => capturedPiece.element.remove(), 260);
    }
  }

  const movingPiece = pieces.find(piece => piece.square === move.from);
  if (!movingPiece) return null;
  movingPiece.square = move.to;
  movingPiece.element.classList.add('fly');
  setTimeout(() => movingPiece.element.classList.remove('fly'), 320);
  placePiece(movingPiece.element, move.to);

  if (move.flags.includes('k') || move.flags.includes('q')) {
    const rank = move.color === 'w' ? '1' : '8';
    const kingSide = move.flags.includes('k');
    const rook = pieces.find(piece => piece.square === (kingSide ? 'h' : 'a') + rank);
    if (rook) {
      rook.square = (kingSide ? 'f' : 'd') + rank;
      rook.element.classList.add('fly');
      setTimeout(() => rook.element.classList.remove('fly'), 320);
      placePiece(rook.element, rook.square);
    }
  }

  if (move.promotion) {
    movingPiece.type = move.promotion;
    const image = movingPiece.element.querySelector('img');
    if (image) image.src = asset(`pieces/${move.color}${move.promotion}.webp`);
  }
  return movingPiece;
}

async function gradeMove(move, fenBefore, fenAfter, historyBefore, movingPiece, currentGameId, analysisId, soundId, capturePromise, outcome) {
  let category = null;
  if (outcome && outcome.checkmate) {
    category = 'mate';
  } else if (outcome && outcome.draw) {
    category = null; // Do not assign ordinary accuracy labels to a terminal draw.
  } else if (isBookMove(historyBefore, move)) {
    category = 'book';
  } else {
    const analysis = await askSearch({
      type: 'analyse',
      fen: fenBefore,
      move: moveUci(move),
      maxDepth: 6,
      budgetMs: 2150
    });
    if (analysis && analysis.depth >= 4 && analysis.stable === true) {
      category = classifyMove(analysis, fenBefore, fenAfter, move, historyBefore);
    } else if (analysis) {
      console.info('easyChess: анализ недостаточно глубокий или нестабильный; значок пропущен', analysis.depth, analysis.stable);
    }
  }

  if (currentGameId !== gameId) return;
  if (analysisId === latestMoveAnalysis && movingPiece && movingPiece.element.isConnected && movingPiece.square === move.to && category) {
    addMoveBadge(movingPiece.element, category);
  }

  // The capture clip is enqueued first. The rating clip is only enqueued after
  // that clip has finished, preserving the requested capture -> grade sequence.
  if (move.captured && capturePromise) await capturePromise;
  if (soundId !== soundToken) return;
  if (category && SOUND_FOR[category]) await enqueueSound(SOUND_FOR[category], soundId);
  else if (!move.captured) tick();
}

function makeMove(from, to, promotion) {
  if (!game || gameOver || botBusy) return;
  const moveToken = soundToken;
  clearSelection();
  $$('.badge').forEach(badge => badge.remove());

  const fenBefore = game.fen();
  const historyBefore = game.history({ verbose: true });
  let move;
  const request = { from, to };
  const moving = game.get(from);
  if (promotion) request.promotion = promotion;
  else if (moving && moving.type === 'p' && (to[1] === '8' || to[1] === '1')) request.promotion = 'q';
  try { move = game.move(request); }
  catch (_) { return; }
  if (!move) return;

  const movingPiece = applyMoveToBoard(move);
  const fenAfter = game.fen();
  const currentGameId = gameId;
  const moveTokenId = ++latestMoveAnalysis;
  refreshHighlights();

  // The capture sound begins first. The grade sound is queued only after analysis
  // has selected a label, and cannot overlap the capture sound.
  const capturePromise = move.captured ? wait(210).then(() => enqueueSound('capture', moveToken)) : null;
  const finished = game.game_over();
  const outcome = finished ? { checkmate: game.in_checkmate(), draw: !game.in_checkmate() } : null;
  const grading = gradeMove(move, fenBefore, fenAfter, historyBefore, movingPiece, currentGameId, moveTokenId, moveToken, capturePromise, outcome)
    .catch(error => console.warn('easyChess: grading skipped', error));

  latestGradePromise = grading;
  if (finished) {
    Promise.race([grading, wait(4200)]).then(() => {
      if (currentGameId === gameId) finishGame();
    });
  } else if (game.turn() !== humanColor) {
    botBusy = true;
    const expectedGame = gameId;
    pendingBotTimer = setTimeout(async () => {
      await latestGradePromise;
      if (expectedGame === gameId && !gameOver) botMove();
    }, 620);
  }
}

function parseUciMove(value) {
  if (!value || value.length < 4) return null;
  return { from: value.slice(0, 2), to: value.slice(2, 4), promotion: value[4] || undefined };
}
async function botMove() {
  if (!game || gameOver || game.turn() === humanColor) return;
  const currentGameId = gameId;
  pendingBotTimer = null;
  $('#think').classList.add('on');
  const result = await askSearch({ type: 'bestmove', fen: game.fen(), level });
  if (currentGameId !== gameId || gameOver || !game || game.turn() === humanColor) {
    $('#think').classList.remove('on');
    return;
  }
  let move = result && parseUciMove(result.move);
  if (!move) {
    const legal = game.moves({ verbose: true });
    if (!legal.length) { $('#think').classList.remove('on'); finishGame(); return; }
    const fallback = legal[0];
    move = { from: fallback.from, to: fallback.to, promotion: fallback.promotion || undefined };
  }
  $('#think').classList.remove('on');
  botBusy = false;
  makeBotMove(move);
}
function makeBotMove(move) {
  if (!game || gameOver || game.turn() === humanColor) return;
  // Reuse the same move pipeline as the human.
  botBusy = false;
  makeMove(move.from, move.to, move.promotion);
}

function finishGame() {
  if (!game || gameOver) return;
  latestMoveAnalysis++;
  gameOver = true;
  botBusy = false;
  let title;
  let subtitle;
  if (game.in_checkmate()) {
    const winner = game.turn() === 'w' ? 'b' : 'w';
    title = winner === humanColor ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ';
    subtitle = 'Шах и мат';
  } else {
    title = 'НИЧЬЯ';
    subtitle = game.in_stalemate() ? 'Пат' : 'Ничья';
  }
  $('#eT').textContent = title;
  $('#eS').textContent = subtitle;
  $('#end').classList.add('on');
  if (S.rx !== '0') {
    stopSounds();
    const index = S.rx === 'r' ? (1 + Math.random() * 3 | 0) : +S.rx;
    enqueueSound(`reaction${index}`, soundToken, true);
  }
}

$('#bGo').onclick = () => { sheet('#shBot', false); newGame(); go('game'); };
$('#gNew').onclick = newGame;
$('#eAgain').onclick = newGame;
const returnToMenu = () => {
  stopSounds();
  latestMoveAnalysis++;
  gameOver = true;
  botBusy = true;
  if (pendingBotTimer) clearTimeout(pendingBotTimer);
  pendingBotTimer = null;
  $('#think').classList.remove('on');
  $('#end').classList.remove('on');
  go('menu');
};
$('#gMenu').onclick = returnToMenu;
$('#eMenu').onclick = returnToMenu;

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    const opened = $$('.sheetw.on');
    if (opened.length) opened[opened.length - 1].classList.remove('on');
  }
});
