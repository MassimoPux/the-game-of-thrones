import type { GameView } from '../engine/engine';
import type { Action, LordId } from '../engine/types';

export type ClientMessage =
  | { t: 'create'; name: string; victoryTarget: number; randomLords: boolean }
  | { t: 'join'; roomId: string; name: string }
  | { t: 'resume'; roomId: string; token: string }
  | { t: 'beginPicking' }
  | { t: 'pickLord'; lord: LordId }
  | { t: 'start' }
  | { t: 'action'; action: Action };

export interface LobbyView {
  id: string;
  hostId: string;
  victoryTarget: number;
  randomLords: boolean;
  seats: { id: string; name: string; lord: LordId | null }[];
  pickOrder: string[] | null;
  started: boolean;
}

export type ServerMessage =
  | { t: 'joined'; roomId: string; token: string; you: string }
  | { t: 'lobby'; lobby: LobbyView; you: string }
  | { t: 'state'; game: GameView }
  | { t: 'error'; message: string };
