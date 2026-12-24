import { useEffect, useRef, useState } from 'react';
import type { GameView } from '../engine/engine';
import type { ClientMessage, LobbyView, ServerMessage } from '../server/protocol';

const STORE = 'ravens-session';

export function useConnection() {
  const ws = useRef<WebSocket | null>(null);
  const queue = useRef<ClientMessage[]>([]);
  const [connected, setConnected] = useState(false);
  const [lobby, setLobby] = useState<LobbyView | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.current = sock;
      sock.onopen = () => {
        setConnected(true);
        const saved = localStorage.getItem(STORE);
        if (saved) sock.send(JSON.stringify({ t: 'resume', ...JSON.parse(saved) }));
        for (const m of queue.current.splice(0)) sock.send(JSON.stringify(m));
      };
      sock.onmessage = (e) => {
        const msg = JSON.parse(e.data) as ServerMessage;
        if (msg.t === 'joined') {
          localStorage.setItem(STORE, JSON.stringify({ roomId: msg.roomId, token: msg.token }));
          setYou(msg.you);
        } else if (msg.t === 'lobby') { setLobby(msg.lobby); setYou(msg.you); }
        else if (msg.t === 'state') setGame(msg.game);
        else if (msg.t === 'error') {
          if (msg.message === 'Could not rejoin that game') localStorage.removeItem(STORE);
          setError(msg.message);
          setTimeout(() => setError(null), 4000);
        }
      };
      sock.onclose = () => {
        setConnected(false);
        if (!closed) retry = setTimeout(open, 1500);
      };
    };
    open();
    return () => { closed = true; clearTimeout(retry); ws.current?.close(); };
  }, []);

  const send = (m: ClientMessage) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
    else queue.current.push(m);
  };
  const leave = () => { localStorage.removeItem(STORE); location.href = location.pathname; };

  return { connected, lobby, game, you, error, send, leave };
}
