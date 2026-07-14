// engine.js — regras puras do Xadamagoshogi (compartilhado entre navegador e API)
// Sem DOM, sem I/O: só o tabuleiro e as regras. Importado por index.html (módulo ES)
// e por api/game.js (função serverless na Vercel).

export const FILES = ['a','b','c','d','e','f','g','h'];

// O bloco 2x2 do centro do tabuleiro 8x8 (linhas/colunas 3 e 4, zero-indexado)
// é a "circunferência": 4 casas especiais, N / L / S / O.
export const NODE_FOR_HOLE = { "3,3": "N", "3,4": "L", "4,3": "O", "4,4": "S" };
export const HOLE_COORD    = { N: [3,3], L: [3,4], O: [4,3], S: [4,4] };

// Adjacência interna da circunferência: N-L-S-O-N (nunca N-S nem L-O direto).
export const INTERNAL_ADJ = { N: ['L','O'], L: ['N','S'], S: ['L','O'], O: ['N','S'] };

// As 2 casas periféricas de cada casa central (únicas portas de entrada/saída).
export const EXIT_SQUARES = {
  N: [[2,3],[3,2]],
  L: [[2,4],[3,5]],
  S: [[5,4],[4,5]],
  O: [[5,3],[4,2]]
};

export const ORTH_DIRS = [[-1,0],[1,0],[0,-1],[0,1]];
export const DIAG_DIRS = [[-1,-1],[-1,1],[1,-1],[1,1]];
export const CENTER_NODES = ['N','L','S','O'];

export function inBounds(r,c){ return r>=0 && r<8 && c>=0 && c<8; }
export function isHoleCoord(r,c){ return NODE_FOR_HOLE[r+","+c] !== undefined; }
export function opponent(color){ return color==='B' ? 'W' : 'B'; }
export function squareName(r,c){ return FILES[c] + (8-r); }

export function initialPieces(){
  const pieces = [];
  let id = 0;
  // Disposição igual às damas: 2 fileiras, só casas escuras. 8 peças por lado.
  const blackGrid = [[0,1],[0,3],[0,5],[0,7],[1,0],[1,2],[1,4],[1,6]];
  const whiteGrid = [[7,0],[7,2],[7,4],[7,6],[6,1],[6,3],[6,5],[6,7]];
  blackGrid.forEach(([r,c]) => pieces.push({ id: 'p'+(id++), color:'B', kind:'grid', r, c, moveType:'orth' }));
  whiteGrid.forEach(([r,c]) => pieces.push({ id: 'p'+(id++), color:'W', kind:'grid', r, c, moveType:'orth' }));
  return pieces;
}

export function gridAt(pieces, r, c){
  return pieces.find(p => p.kind==='grid' && p.r===r && p.c===c) || null;
}
export function circleAt(pieces, node){
  return pieces.find(p => p.kind==='circle' && p.node===node) || null;
}
export function countPieces(pieces, color){
  return pieces.filter(p => p.color===color).length;
}
export function occupiesAllCenters(pieces, color){
  return CENTER_NODES.every(n => {
    const p = circleAt(pieces, n);
    return p && p.color===color;
  });
}

// Gera os movimentos "de forma legal" de uma peça, ANTES do filtro da regra das 3 capturas.
export function rawMovesForPiece(pieces, piece){
  const moves = [];
  if(piece.kind === 'circle'){
    const node = piece.node;
    for(const adj of INTERNAL_ADJ[node]){
      const occ = circleAt(pieces, adj);
      if(!occ) moves.push({ pieceId:piece.id, kind:'internal', to:{kind:'circle', node:adj}, captureId:null });
      else if(occ.color !== piece.color) moves.push({ pieceId:piece.id, kind:'internal', to:{kind:'circle', node:adj}, captureId:occ.id });
    }
    for(const [er,ec] of EXIT_SQUARES[node]){
      const occ = gridAt(pieces, er, ec);
      if(!occ) moves.push({ pieceId:piece.id, kind:'exit', to:{kind:'grid', r:er, c:ec}, captureId:null });
      else if(occ.color !== piece.color) moves.push({ pieceId:piece.id, kind:'exit', to:{kind:'grid', r:er, c:ec}, captureId:occ.id });
    }
  } else {
    const dirs = piece.moveType === 'orth' ? ORTH_DIRS : DIAG_DIRS;
    for(const [dr,dc] of dirs){
      const tr = piece.r + dr, tc = piece.c + dc;
      if(!inBounds(tr,tc)) continue;
      const holeNode = NODE_FOR_HOLE[tr+","+tc];
      if(holeNode){
        if(piece.moveType !== 'orth') continue; // só movimento ortogonal entra na circunferência
        const occ = circleAt(pieces, holeNode);
        if(!occ) moves.push({ pieceId:piece.id, kind:'entry', to:{kind:'circle', node:holeNode}, captureId:null });
        else if(occ.color !== piece.color) moves.push({ pieceId:piece.id, kind:'entry', to:{kind:'circle', node:holeNode}, captureId:occ.id });
      } else {
        const occ = gridAt(pieces, tr, tc);
        if(!occ) moves.push({ pieceId:piece.id, kind:'move', to:{kind:'grid', r:tr, c:tc}, captureId:null });
        else if(occ.color !== piece.color) moves.push({ pieceId:piece.id, kind:'move', to:{kind:'grid', r:tr, c:tc}, captureId:occ.id });
      }
    }
  }
  return moves;
}

export function allRawMoves(pieces, color){
  let moves = [];
  for(const p of pieces) if(p.color === color) moves = moves.concat(rawMovesForPiece(pieces, p));
  return moves;
}

export function applyMove(pieces, move){
  let next = pieces.map(p => ({...p}));
  if(move.captureId) next = next.filter(p => p.id !== move.captureId);
  const idx = next.findIndex(p => p.id === move.pieceId);
  const piece = next[idx];
  const isPlainGridMove = (move.kind === 'move'); // só isso alterna orto/diagonal
  if(move.to.kind === 'grid'){
    piece.kind = 'grid'; piece.r = move.to.r; piece.c = move.to.c; delete piece.node;
  } else {
    piece.kind = 'circle'; piece.node = move.to.node; delete piece.r; delete piece.c;
  }
  if(isPlainGridMove) piece.moveType = piece.moveType === 'orth' ? 'diag' : 'orth';
  return next;
}

// Filtra: proibido completar a ocupação das 4 casas centrais com menos de 3 capturas.
export function legalMovesForColor(pieces, color, captureCount){
  return allRawMoves(pieces, color).filter(mv => {
    const projected = captureCount + (mv.captureId ? 1 : 0);
    const next = applyMove(pieces, mv);
    if(occupiesAllCenters(next, color) && projected < 3) return false;
    return true;
  });
}

export function hasAnyCapture(pieces, color){
  return allRawMoves(pieces, color).some(m => m.captureId);
}
export function hasCaptureAgainstNodes(pieces, color, nodes){
  return allRawMoves(pieces, color).some(m => {
    if(!m.captureId) return false;
    const target = pieces.find(p => p.id === m.captureId);
    return target && target.kind === 'circle' && nodes.includes(target.node);
  });
}

export function notation(move, piecesBefore){
  const piece = piecesBefore.find(p => p.id === move.pieceId);
  const fromLabel = piece.kind === 'grid' ? squareName(piece.r, piece.c) : piece.node;
  const toLabel = move.to.kind === 'grid' ? squareName(move.to.r, move.to.c) : move.to.node;
  return fromLabel + (move.captureId ? '\u00d7' : '\u2013') + toLabel;
}

// Verifica fim de jogo logo após "mover" ter feito seu lance.
export function checkGameEnd(pieces, mover, captures){
  if(occupiesAllCenters(pieces, mover)){
    const threat = hasCaptureAgainstNodes(pieces, opponent(mover), CENTER_NODES);
    if(!threat){
      return { over:true, winner:mover, reasonKey:'center', reason:'Controle total da circunferência central (N, S, L, O), sem ameaça imediata de captura.' };
    }
  }
  if(countPieces(pieces,'B') <= 3 && countPieces(pieces,'W') <= 3){
    return { over:true, winner:null, reasonKey:'draw', reason:'Ambos os jogadores ficaram com 3 peças ou menos.' };
  }
  const next = opponent(mover);
  const nextCount = countPieces(pieces, next);
  const moverCount = countPieces(pieces, mover);
  if(nextCount <= 3 && moverCount >= 4 && !hasAnyCapture(pieces, next)){
    return { over:true, winner:mover, reasonKey:'material', reason:'O adversário ficou sem material suficiente e sem captura de resgate.' };
  }
  const legal = legalMovesForColor(pieces, next, captures[next]);
  if(legal.length === 0){
    return { over:true, winner:mover, reasonKey:'stalemate', reason:'O adversário não possui nenhum movimento legal.' };
  }
  return { over:false, winner:null, reasonKey:null, reason:'' };
}
