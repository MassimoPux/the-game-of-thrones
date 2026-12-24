export type LordId =
  | 'stark' | 'bolton' | 'tully' | 'frey' | 'arryn' | 'greyjoy'
  | 'lannister' | 'stannis' | 'tyrell' | 'renly' | 'martell';

export type Temperament = 'oathbound' | 'just' | 'pragmatic' | 'ruthless';
export type Phase = 'council' | 'muster' | 'orders' | 'ended';

/** How a polity or vassal is bound to its lord, which sets its loyalty roll. */
export type Bond = 'honour' | 'dread' | 'kin';

export interface FamilyCard {
  id: string;
  name: string;
  /** Rounds until they come of age. 0 = adult. */
  childRounds: number;
}

export interface Player {
  id: string;
  name: string;
  lord: LordId;
  gold: number;
  grain: number;
  honour: number;
  dread: number;
  family: FamilyCard[];
  /** Levies still to place this round during muster. */
  musterPool: number;
  /** True once the player has used their diplomacy action this round. */
  usedDiplomacy: boolean;
  ready: boolean;
  out: boolean;
}

export interface TerritoryState {
  id: string;
  /** Player who holds it, or null for a neutral polity. */
  owner: string | null;
  /** For held land: how it is held. */
  status: 'core' | 'vassal' | 'conquered' | null;
  /** Loyalty bond for vassals and for neutral polities bound to a player. */
  bond: Bond | null;
  /** A neutral polity allied or submitted to this player. */
  boundTo: string | null;
  levies: number;
  /** Ruin tokens lowering fertility / population. */
  ruinF: number;
  ruinP: number;
  /** Rounds before a razed territory starts recovering. */
  razeCooldown: number;
}

export type Order =
  | { kind: 'march'; from: string; to: string; count: number }
  | { kind: 'raid'; from: string; to: string }
  | { kind: 'hold'; from: string };

export interface Agreement {
  id: string;
  kind: 'pact' | 'alliance';
  a: string;
  b: string;
  /** Round after which a pact expires. Alliances never expire. */
  expires: number | null;
}

export interface Proposal {
  id: string;
  kind: 'pact' | 'alliance';
  from: string;
  to: string;
}

export interface LogEntry {
  round: number;
  text: string;
}

export interface GameState {
  id: string;
  seed: number;
  round: number;
  phase: Phase;
  victoryTarget: number;
  robertAlive: boolean;
  players: Player[];
  territories: Record<string, TerritoryState>;
  /** Secret orders for the current round, by player id. */
  orders: Record<string, Order[]>;
  agreements: Agreement[];
  proposals: Proposal[];
  log: LogEntry[];
  winners: string[];
  nextId: number;
}

export type Action =
  | { type: 'ready' }
  // council (one diplomacy action per round, except proposals/answers which are free)
  | { type: 'allyPolity'; territory: string }
  | { type: 'demandSubmission'; territory: string }
  | { type: 'vassalise'; territory: string }
  | { type: 'installLord'; territory: string; familyId: string }
  | { type: 'raze'; territory: string }
  | { type: 'propose'; kind: 'pact' | 'alliance'; to: string }
  | { type: 'answer'; proposalId: string; accept: boolean }
  | { type: 'trade'; to: string; gold: number; grain: number }
  // muster
  | { type: 'place'; territory: string; count: number }
  | { type: 'buyLevies'; count: number }
  // orders
  | { type: 'setOrders'; orders: Order[] };
