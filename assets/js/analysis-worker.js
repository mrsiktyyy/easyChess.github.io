/*
 * easyChess analysis worker
 * Lightweight iterative-deepening negamax + alpha-beta + quiescence.
 * The worker keeps chess search away from the UI thread, so piece animations stay smooth.
 * Uses the same chess.js version as the main application.
 */
(() => {
  'use strict';

  const CHESS_SOURCES = [
    'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js',
    'https://cdn.jsdelivr.net/npm/chess.js@0.10.3/chess.min.js',
    'https://unpkg.com/chess.js@0.10.3/chess.min.js'
  ];

  let chessLoaded = false;
  for (const source of CHESS_SOURCES) {
    try {
      importScripts(source);
      if (typeof Chess === 'function') {
        chessLoaded = true;
        break;
      }
    } catch (_) {
      // Try the next CDN.
    }
  }

  if (!chessLoaded) {
    self.postMessage({ type: 'ready', ok: false, error: 'Не удалось загрузить библиотеку шахматных правил в анализатор.' });
    return;
  }

  const VALUE = { p: 100, n: 325, b: 335, r: 500, q: 950, k: 0 };
  const INF = 32000;
  const MATE = 30000;
  const MATE_BAND = 29000;
  const MAX_QUIESCENCE = 9;
  const MAX_TT_ENTRIES = 70000;
  const ABORT = Object.freeze({ reason: 'time-limit' });

  const uci = move => move.from + move.to + (move.promotion || '');
  const moveSpec = move => ({ from: move.from, to: move.to, promotion: move.promotion });
  const positionKey = game => game.fen().split(' ').slice(0, 5).join(' ');

  function findMove(game, moveUci) {
    return game.moves({ verbose: true }).find(move => uci(move) === moveUci) || null;
  }

  function orderedMoves(game, moves, ttMove, ply, context) {
    const killers = context.killers[ply] || [];
    return moves.sort((a, b) => moveOrder(b, ttMove, killers, context) - moveOrder(a, ttMove, killers, context));
  }

  function moveOrder(move, ttMove, killers, context) {
    const key = uci(move);
    if (key === ttMove) return 1_000_000;
    if (move.promotion) return 800_000 + VALUE[move.promotion];
    if (move.captured) return 500_000 + VALUE[move.captured] * 10 - VALUE[move.piece];
    if (killers.includes(key)) return 300_000 - killers.indexOf(key) * 1000;
    return context.history.get(key) || 0;
  }

  function evaluate(game) {
    const board = game.board();
    const files = { w: Array(8).fill(0), b: Array(8).fill(0) };
    const pieceCounts = { w: { b: 0, n: 0 }, b: { b: 0, n: 0 } };
    let phase = 0;
    let whiteScore = 0;

    // Count all pawns first so doubled/isolated-pawn scoring does not depend on
    // the order in which the board array happens to be traversed.
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        if (piece.type === 'p') files[piece.color][f]++;
        if (piece.type === 'n' || piece.type === 'b') pieceCounts[piece.color][piece.type]++;
        if (piece.type === 'q') phase += 4;
        else if (piece.type === 'r') phase += 2;
        else if (piece.type === 'b' || piece.type === 'n') phase += 1;
      }
    }

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        const color = piece.color;
        const sign = color === 'w' ? 1 : -1;
        const progress = color === 'w' ? 6 - r : r - 1;
        const center = 7 - (Math.abs(f - 3.5) + Math.abs(r - 3.5));
        let bonus = 0;

        switch (piece.type) {
          case 'p': {
            bonus += progress * 8;
            if (f === 3 || f === 4) bonus += 5;
            if (files[color][f] > 1) bonus -= 10;
            const isolated = (f === 0 || files[color][f - 1] === 0) && (f === 7 || files[color][f + 1] === 0);
            if (isolated) bonus -= 10;
            let passed = true;
            for (let rr = 0; rr < 8; rr++) {
              for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) {
                const enemy = board[rr][ff];
                if (!enemy || enemy.color === color || enemy.type !== 'p') continue;
                if ((color === 'w' && rr < r) || (color === 'b' && rr > r)) passed = false;
              }
            }
            if (passed) bonus += 8 + progress * progress * 2;
            break;
          }
          case 'n':
            bonus += center * 11 - 18;
            if (r === (color === 'w' ? 7 : 0) && (f === 0 || f === 7)) bonus -= 12;
            break;
          case 'b':
            bonus += center * 5;
            break;
          case 'r': {
            const ownPawns = files[color][f];
            const enemyPawns = files[color === 'w' ? 'b' : 'w'][f];
            if (!ownPawns) bonus += enemyPawns ? 8 : 17;
            if ((color === 'w' && r === 1) || (color === 'b' && r === 6)) bonus += 18;
            break;
          }
          case 'q':
            bonus += center * 2;
            break;
          case 'k':
            if (phase > 14) {
              // Keep the king sheltered during the middlegame.
              const homeRow = color === 'w' ? 7 : 0;
              bonus -= Math.abs(r - homeRow) * 12;
              if (f === 6 || f === 2) bonus += 24;
              const shieldRow = color === 'w' ? r - 1 : r + 1;
              if (shieldRow >= 0 && shieldRow < 8) {
                for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) {
                  const shield = board[shieldRow][ff];
                  if (shield && shield.color === color && shield.type === 'p') bonus += 9;
                }
              }
            } else {
              bonus += center * 10;
            }
            break;
        }
        whiteScore += sign * (VALUE[piece.type] + bonus);
      }
    }

    // The bishop pair is a long-term advantage, not a tactical certainty.
    if (pieceCounts.w.b >= 2) whiteScore += 28;
    if (pieceCounts.b.b >= 2) whiteScore -= 28;

    // Give a small tempo bonus to the side to move.
    whiteScore += game.turn() === 'w' ? 7 : -7;
    return game.turn() === 'w' ? whiteScore : -whiteScore;
  }

  function checkTime(context) {
    context.nodes++;
    if ((context.nodes & 1023) === 0 && performance.now() >= context.deadline) throw ABORT;
  }

  function storeKiller(context, ply, moveUci) {
    if (!context.killers[ply]) context.killers[ply] = [];
    const list = context.killers[ply];
    if (list[0] === moveUci) return;
    context.killers[ply] = [moveUci, list[0]].filter(Boolean).slice(0, 2);
  }

  function scoreToTable(score, ply) {
    if (score > MATE_BAND) return score + ply;
    if (score < -MATE_BAND) return score - ply;
    return score;
  }

  function scoreFromTable(score, ply) {
    if (score > MATE_BAND) return score - ply;
    if (score < -MATE_BAND) return score + ply;
    return score;
  }

  function quiescence(game, alpha, beta, ply, qply, context) {
    checkTime(context);
    if (game.in_checkmate()) return -MATE + ply;
    if (game.in_draw()) return 0;

    const inCheck = game.in_check();
    let standPat = -INF;
    if (!inCheck) {
      standPat = evaluate(game);
      if (standPat >= beta) return standPat;
      if (standPat > alpha) alpha = standPat;
    }

    const allMoves = game.moves({ verbose: true });
    if (!allMoves.length) return inCheck ? -MATE + ply : 0;
    if (qply >= MAX_QUIESCENCE) return inCheck ? evaluate(game) - 100 : alpha;

    const moves = inCheck ? allMoves : allMoves.filter(move => move.captured || move.promotion);
    orderedMoves(game, moves, null, ply, context);

    for (const move of moves) {
      game.move(moveSpec(move));
      const score = -quiescence(game, -beta, -alpha, ply + 1, qply + 1, context);
      game.undo();
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(game, depth, alpha, beta, ply, context) {
    checkTime(context);
    if (game.in_checkmate()) return -MATE + ply;
    if (game.in_draw()) return 0;
    if (depth <= 0) return quiescence(game, alpha, beta, ply, 0, context);

    const key = positionKey(game);
    const originalAlpha = alpha;
    const entry = context.table.get(key);
    let ttMove = entry && entry.bestMove;
    if (entry && entry.depth >= depth) {
      const cached = scoreFromTable(entry.score, ply);
      if (entry.flag === 'exact') return cached;
      if (entry.flag === 'lower' && cached >= beta) return cached;
      if (entry.flag === 'upper' && cached <= alpha) return cached;
    }

    const moves = orderedMoves(game, game.moves({ verbose: true }), ttMove, ply, context);
    if (!moves.length) return game.in_check() ? -MATE + ply : 0;

    let bestScore = -INF;
    let bestMove = null;
    for (const move of moves) {
      const keyMove = uci(move);
      game.move(moveSpec(move));
      const score = -negamax(game, depth - 1, -beta, -alpha, ply + 1, context);
      game.undo();

      if (score > bestScore) {
        bestScore = score;
        bestMove = keyMove;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!move.captured && !move.promotion) {
          storeKiller(context, ply, keyMove);
          context.history.set(keyMove, Math.min(100000, (context.history.get(keyMove) || 0) + depth * depth * 8));
        }
        break;
      }
    }

    if (context.table.size > MAX_TT_ENTRIES) context.table.clear();
    const flag = bestScore <= originalAlpha ? 'upper' : bestScore >= beta ? 'lower' : 'exact';
    context.table.set(key, { depth, score: scoreToTable(bestScore, ply), flag, bestMove });
    return bestScore;
  }

  function extractPv(rootFen, firstMove, maxPly, context) {
    const game = new Chess(rootFen);
    const pv = [];
    let current = firstMove;
    for (let ply = 0; ply < maxPly; ply++) {
      const move = findMove(game, current);
      if (!move) break;
      pv.push(current);
      game.move(moveSpec(move));
      const entry = context.table.get(positionKey(game));
      if (!entry || !entry.bestMove) break;
      current = entry.bestMove;
    }
    return pv;
  }

  function searchRoot(game, depth, context) {
    const rootFen = game.fen();
    const entry = context.table.get(positionKey(game));
    const moves = orderedMoves(game, game.moves({ verbose: true }), entry && entry.bestMove, 0, context);
    if (!moves.length) return { move: null, score: game.in_check() ? -MATE : 0, pv: [] };

    let alpha = -INF;
    let bestScore = -INF;
    let bestMove = null;
    for (const move of moves) {
      const keyMove = uci(move);
      game.move(moveSpec(move));
      const score = -negamax(game, depth - 1, -INF, -alpha, 1, context);
      game.undo();
      if (score > bestScore) {
        bestScore = score;
        bestMove = keyMove;
      }
      if (score > alpha) alpha = score;
    }
    context.table.set(positionKey(game), { depth, score: scoreToTable(bestScore, 0), flag: 'exact', bestMove });
    return { move: bestMove, score: bestScore, pv: extractPv(rootFen, bestMove, depth, context) };
  }

  function searchForced(game, moveUci, depth, context) {
    const rootFen = game.fen();
    const move = findMove(game, moveUci);
    if (!move) return null;
    game.move(moveSpec(move));
    const score = -negamax(game, depth - 1, -INF, INF, 1, context);
    game.undo();
    return { score, pv: extractPv(rootFen, moveUci, depth, context) };
  }

  function createContext(budgetMs) {
    return {
      nodes: 0,
      deadline: performance.now() + budgetMs,
      table: new Map(),
      killers: [],
      history: new Map()
    };
  }

  function scoreInfo(score) {
    if (score > MATE_BAND) return { cp: null, mate: Math.max(1, Math.ceil((MATE - score) / 2)) };
    if (score < -MATE_BAND) return { cp: null, mate: -Math.max(1, Math.ceil((MATE + score) / 2)) };
    return { cp: Math.round(score), mate: null };
  }

  function runAnalysis(request) {
    const game = new Chess(request.fen);
    const playedMove = String(request.move || '');
    const budgetMs = Math.max(250, Math.min(2200, Number(request.budgetMs) || 1400));
    const maxDepth = Math.max(2, Math.min(7, Number(request.maxDepth) || 5));
    const context = createContext(budgetMs);
    let complete = null;
    let previousIteration = null;

    for (let depth = 1; depth <= maxDepth; depth++) {
      try {
        const best = searchRoot(game, depth, context);
        if (!best.move) break;
        const played = best.move === playedMove
          ? { score: best.score, pv: best.pv }
          : searchForced(game, playedMove, depth, context);
        if (!played) break;
        const currentIteration = {
          bestMove: best.move,
          bestScore: best.score,
          playedScore: played.score,
          bestPv: best.pv,
          playedPv: played.pv,
          depth,
          nodes: context.nodes
        };
        // A badge is allowed only after two consecutive completed depths agree
        // on the best move and stay reasonably close in both evaluations.
        // Large swings commonly mean a tactic is still being discovered.
        const stable = !!previousIteration &&
          currentIteration.bestMove === previousIteration.bestMove &&
          Math.abs(currentIteration.bestScore - previousIteration.bestScore) <= 120 &&
          Math.abs(currentIteration.playedScore - previousIteration.playedScore) <= 120;
        complete = { ...currentIteration, stable };
        previousIteration = currentIteration;
      } catch (error) {
        if (error !== ABORT) throw error;
        break;
      }
    }

    // Always expose score type explicitly: positive mate means a forced win for
    // the player who made the analysed move; negative mate means a forced loss.
    if (!complete) return null;
    const bestInfo = scoreInfo(complete.bestScore);
    const playedInfo = scoreInfo(complete.playedScore);
    return {
      ...complete,
      bestCp: bestInfo.cp,
      bestMate: bestInfo.mate,
      playedCp: playedInfo.cp,
      playedMate: playedInfo.mate
    };
  }

  function runBestMove(request) {
    const game = new Chess(request.fen);
    const level = Math.max(0, Math.min(2, Number(request.level) || 0));
    const budgets = [180, 420, 900];
    const depths = [2, 3, 5];
    const context = createContext(budgets[level]);
    let complete = null;
    for (let depth = 1; depth <= depths[level]; depth++) {
      try {
        const result = searchRoot(game, depth, context);
        if (result.move) complete = { move: result.move, score: result.score, depth };
      } catch (error) {
        if (error !== ABORT) throw error;
        break;
      }
    }
    if (!complete) {
      const legal = game.moves({ verbose: true });
      if (!legal.length) return null;
      const fallback = legal[Math.floor(Math.random() * legal.length)];
      complete = { move: uci(fallback), score: 0, depth: 0 };
    }
    return { ...complete, nodes: context.nodes };
  }

  self.onmessage = event => {
    const request = event.data || {};
    if (!request.id) return;
    try {
      let result = null;
      if (request.type === 'analyse') result = runAnalysis(request);
      else if (request.type === 'bestmove') result = runBestMove(request);
      self.postMessage({ type: 'result', id: request.id, ok: true, result });
    } catch (error) {
      self.postMessage({ type: 'result', id: request.id, ok: false, error: String(error && error.message || error) });
    }
  };

  self.postMessage({ type: 'ready', ok: true, engine: 'easyChess Search · alpha-beta + quiescence' });
})();
