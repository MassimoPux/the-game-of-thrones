import express from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { LORD_IDS } from '../engine/data';
import { applyAction, createGame, RuleError, viewFor } from '../engine/engine';
import type { Action, GameState, LordId } from '../engine/types';
import type { ClientMessage, LobbyView, ServerMessage } from './protocol';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SAVE_DIR = process.env.SAVE_DIR ?? join(root, 'saves');
const PORT = Number(process.env.PORT ?? 3000);

interface Seat { id: string; token: string; name: string; lord: LordId | null }
interface Room {
  id: string;
  hostId: string;
  victoryTarget: number;
  randomLords: boolean;
  seats: Seat[];
  /** Random pick order, set when lord selection begins. */
  pickOrder: string[] | null;
  game: GameState | null;
}

const rooms = new Map<string, Room>();
const sockets = new Map<WebSocket, { roomId: string; seatId: string }>();

// ------------------------------------------------------------ persistence

mkdirSync(SAVE_DIR, { recursive: true });
const savePath = (id: string) => join(SAVE_DIR, `${id}.json`);
function save(room: Room) {
  writeFileSync(savePath(room.id), JSON.stringify(room));
}
function load(id: string): Room | undefined {
  if (rooms.has(id)) return rooms.get(id);
  if (!/^[A-Z0-9]+$/.test(id) || !existsSync(savePath(id))) return undefined;
  const room = JSON.parse(readFileSync(savePath(id), 'utf8')) as Room;
  rooms.set(id, room);
  return room;
}

// ------------------------------------------------------------ helpers

const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');
const token = () => randomBytes(16).toString('hex');

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function lobbyView(room: Room): LobbyView {
  return {
    id: room.id, hostId: room.hostId, victoryTarget: room.victoryTarget, randomLords: room.randomLords,
    seats: room.seats.map(({ id, name, lord }) => ({ id, name, lord })),
    pickOrder: room.pickOrder, started: room.game !== null,
  };
}

function broadcast(room: Room) {
  for (const [ws, who] of sockets) {
    if (who.roomId !== room.id) continue;
    send(ws, { t: 'lobby', lobby: lobbyView(room), you: who.seatId });
    if (room.game) send(ws, { t: 'state', game: viewFor(room.game, who.seatId) });
  }
}

function currentPicker(room: Room): string | null {
  if (!room.pickOrder) return null;
  return room.pickOrder.find((id) => room.seats.find((s) => s.id === id)!.lord === null) ?? null;
}

// ------------------------------------------------------------ message handling

function handle(ws: WebSocket, msg: ClientMessage) {
  if (msg.t === 'create') {
    const id = code();
    const seat: Seat = { id: 's1', token: token(), name: clean(msg.name), lord: null };
    const room: Room = {
      id, hostId: seat.id, victoryTarget: clampTarget(msg.victoryTarget), randomLords: !!msg.randomLords,
      seats: [seat], pickOrder: null, game: null,
    };
    rooms.set(id, room);
    return joinSocket(ws, room, seat);
  }
  if (msg.t === 'join') {
    const room = load(msg.roomId.toUpperCase());
    if (!room) throw new RuleError('No game with that code');
    if (room.pickOrder || room.game) throw new RuleError('That game has already started');
    if (room.seats.length >= LORD_IDS.length) throw new RuleError('That game is full');
    const seat: Seat = { id: `s${room.seats.length + 1}`, token: token(), name: clean(msg.name), lord: null };
    room.seats.push(seat);
    return joinSocket(ws, room, seat);
  }
  if (msg.t === 'resume') {
    const room = load(msg.roomId.toUpperCase());
    const seat = room?.seats.find((s) => s.token === msg.token);
    if (!room || !seat) throw new RuleError('Could not rejoin that game');
    return joinSocket(ws, room, seat);
  }

  const who = sockets.get(ws);
  if (!who) throw new RuleError('Join a game first');
  const room = rooms.get(who.roomId)!;
  const isHost = room.hostId === who.seatId;

  switch (msg.t) {
    case 'beginPicking': {
      if (!isHost) throw new RuleError('Only the host can do that');
      if (room.pickOrder) throw new RuleError('Lord selection has already begun');
      if (room.seats.length < 2) throw new RuleError('You need at least 2 players');
      const order = shuffle(room.seats.map((s) => s.id));
      room.pickOrder = order;
      if (room.randomLords) {
        const lords = shuffle([...LORD_IDS]);
        room.seats.forEach((s, i) => { s.lord = lords[i]; });
      }
      break;
    }
    case 'pickLord': {
      if (currentPicker(room) !== who.seatId) throw new RuleError("It isn't your turn to pick");
      if (!LORD_IDS.includes(msg.lord)) throw new RuleError('Unknown lord');
      if (room.seats.some((s) => s.lord === msg.lord)) throw new RuleError('That lord is taken');
      room.seats.find((s) => s.id === who.seatId)!.lord = msg.lord;
      break;
    }
    case 'start': {
      if (!isHost) throw new RuleError('Only the host can start');
      if (room.game) throw new RuleError('Already started');
      if (!room.pickOrder || room.seats.some((s) => !s.lord)) throw new RuleError('Everyone must pick a lord first');
      room.game = createGame(room.id, room.seats.map((s) => ({ id: s.id, name: s.name, lord: s.lord! })), {
        seed: randomInt(2 ** 31), victoryTarget: room.victoryTarget,
      });
      break;
    }
    case 'action': {
      if (!room.game) throw new RuleError('The game has not started');
      applyAction(room.game, who.seatId, msg.action as Action);
      break;
    }
  }
  save(room);
  broadcast(room);
}

function joinSocket(ws: WebSocket, room: Room, seat: Seat) {
  sockets.set(ws, { roomId: room.id, seatId: seat.id });
  send(ws, { t: 'joined', roomId: room.id, token: seat.token, you: seat.id });
  save(room);
  broadcast(room);
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = randomInt(i + 1); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
const clean = (s: unknown) => String(s ?? '').trim().slice(0, 24) || 'Lord Nobody';
const clampTarget = (n: unknown) => [15, 20, 25, 30].includes(Number(n)) ? Number(n) : 20;

// ------------------------------------------------------------ boot

const app = express();
app.use(express.static(join(root, 'dist/client')));
app.get('/health', (_req, res) => { res.send('ok'); });
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    try {
      handle(ws, JSON.parse(String(data)) as ClientMessage);
    } catch (e) {
      const message = e instanceof RuleError ? e.message : 'Something went wrong';
      if (!(e instanceof RuleError)) console.error(e);
      send(ws, { t: 'error', message });
    }
  });
  ws.on('close', () => sockets.delete(ws));
});

server.listen(PORT, () => console.log(`The Game Of Thrones server on http://localhost:${PORT}`));
