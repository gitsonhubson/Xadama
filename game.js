// api/game.js — função serverless única da Vercel.
// Ações (via ?action=... no GET, ou {action:...} no corpo JSON do POST):
//   create  (POST) -> cria uma sala nova, você entra como Pretas
//   join    (POST) -> entra numa sala existente pelo código, você vira Brancas (ou espectador)
//   state   (GET)  -> estado atual da sala (usado para polling)
//   move    (POST) -> tenta um lance
//   reset   (POST) -> reinicia a partida na mesma sala (revanche), mantendo os jogadores

import { kv } from '@vercel/kv';
import * as E from '../engine.js';

const ROOM_TTL_SECONDS = 60 * 60 * 24; // limpa salas abandonadas depois de 24h
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I para evitar confusão

function randomCode(len = 5){
  let s = '';
  for(let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}
function randomToken(){
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
function roomKey(code){ return 'room:' + String(code || '').toUpperCase(); }

function freshRoom(code){
  return {
    code,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'waiting', // waiting | active | over
    players: { B: null, W: null },
    pieces: E.initialPieces(),
    turn: 'B',
    captures: { B: 0, W: 0 },
    moveNo: 1,
    history: [],
    lastMove: null,
    gameOver: false,
    winner: null,
    reason: '',
    reasonKey: null,
    version: 1
  };
}

async function saveRoom(room){
  room.updatedAt = Date.now();
  await kv.set(roomKey(room.code), room, { ex: ROOM_TTL_SECONDS });
}

export default async function handler(req, res){
  res.setHeader('Cache-Control', 'no-store');
  try{
    const isPost = req.method === 'POST';
    const params = isPost ? (req.body || {}) : (req.query || {});
    const action = params.action;

    if(!action){
      return res.status(400).json({ ok:false, error:'Ação não especificada.' });
    }

    if(action === 'create'){
      let code = null;
      for(let i = 0; i < 6; i++){
        const candidate = randomCode();
        const existing = await kv.get(roomKey(candidate));
        if(!existing){ code = candidate; break; }
      }
      if(!code) return res.status(500).json({ ok:false, error:'Não foi possível gerar uma sala, tente de novo.' });

      const room = freshRoom(code);
      const token = randomToken();
      room.players.B = token;
      await saveRoom(room);
      return res.status(200).json({ ok:true, code, color:'B', token, room });
    }

    if(action === 'join'){
      const code = String(params.code || '').toUpperCase().trim();
      if(!code) return res.status(400).json({ ok:false, error:'Informe o código da sala.' });
      const room = await kv.get(roomKey(code));
      if(!room) return res.status(404).json({ ok:false, error:'Sala não encontrada.' });

      const token = randomToken();
      if(!room.players.B){
        room.players.B = token;
      } else if(!room.players.W){
        room.players.W = token;
        room.status = 'active';
      } else {
        // sala cheia: entra como espectador (somente leitura)
        return res.status(200).json({ ok:true, code, color:null, spectator:true, token, room });
      }
      await saveRoom(room);
      const color = room.players.B === token ? 'B' : 'W';
      return res.status(200).json({ ok:true, code, color, token, room });
    }

    if(action === 'state'){
      const code = String(params.code || '').toUpperCase().trim();
      if(!code) return res.status(400).json({ ok:false, error:'Informe o código da sala.' });
      const room = await kv.get(roomKey(code));
      if(!room) return res.status(404).json({ ok:false, error:'Sala não encontrada.' });
      return res.status(200).json({ ok:true, room });
    }

    if(action === 'move'){
      const code = String(params.code || '').toUpperCase().trim();
      const token = params.token;
      const move = params.move;
      if(!code || !token || !move) return res.status(400).json({ ok:false, error:'Requisição de lance incompleta.' });

      const room = await kv.get(roomKey(code));
      if(!room) return res.status(404).json({ ok:false, error:'Sala não encontrada.' });
      if(room.gameOver) return res.status(400).json({ ok:false, error:'A partida já terminou.' });
      if(room.status !== 'active') return res.status(400).json({ ok:false, error:'Aguardando o segundo jogador entrar na sala.' });

      const color = room.players.B === token ? 'B' : (room.players.W === token ? 'W' : null);
      if(!color) return res.status(403).json({ ok:false, error:'Você não é um jogador desta sala.' });
      if(room.turn !== color) return res.status(400).json({ ok:false, error:'Não é a sua vez.' });

      const legal = E.legalMovesForColor(room.pieces, color, room.captures[color]);
      const match = legal.find(m =>
        m.pieceId === move.pieceId &&
        m.kind === move.kind &&
        m.to.kind === move.to.kind &&
        (m.to.kind === 'grid'
          ? (m.to.r === move.to.r && m.to.c === move.to.c)
          : (m.to.node === move.to.node))
      );
      if(!match) return res.status(400).json({ ok:false, error:'Movimento ilegal.' });

      const text = E.notation(match, room.pieces);
      room.pieces = E.applyMove(room.pieces, match);
      if(match.captureId) room.captures[color] += 1;
      room.history.push({ num: room.moveNo, color, text, capture: !!match.captureId });
      if(color === 'W') room.moveNo += 1;
      room.lastMove = match;

      const result = E.checkGameEnd(room.pieces, color, room.captures);
      if(result.over){
        room.gameOver = true;
        room.status = 'over';
        room.winner = result.winner;
        room.reason = result.reason;
        room.reasonKey = result.reasonKey;
      } else {
        room.turn = E.opponent(color);
      }
      room.version += 1;
      await saveRoom(room);
      return res.status(200).json({ ok:true, room });
    }

    if(action === 'reset'){
      const code = String(params.code || '').toUpperCase().trim();
      const token = params.token;
      const room = await kv.get(roomKey(code));
      if(!room) return res.status(404).json({ ok:false, error:'Sala não encontrada.' });
      if(room.players.B !== token && room.players.W !== token){
        return res.status(403).json({ ok:false, error:'Você não é um jogador desta sala.' });
      }
      const fresh = freshRoom(room.code);
      fresh.players = room.players;
      fresh.status = (room.players.B && room.players.W) ? 'active' : 'waiting';
      fresh.version = (room.version || 1) + 1;
      await saveRoom(fresh);
      return res.status(200).json({ ok:true, room: fresh });
    }

    return res.status(400).json({ ok:false, error:'Ação desconhecida.' });

  } catch(err){
    return res.status(500).json({ ok:false, error: 'Erro interno: ' + (err && err.message ? err.message : String(err)) });
  }
}
