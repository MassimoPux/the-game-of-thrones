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
  /** The character currently leading the house (changes on succession). */
  lordName: string;
  /** Where each character stands: 'lord' or a family card id → territory id. */
  locations: Record<string, string>;
  /** True while the ruling lord is someone's captive. */
  lordCaptive: boolean;
  /** The player this house is sworn to, if any. */
  liege: string | null;
  /** Permanent marks such as 'accursed'. */
  marks: string[];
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
  | { kind: 'march'; from: string; to: string; count: number; commander?: string }
  | { kind: 'raid'; from: string; to: string }
  | { kind: 'hold'; from: string };

export interface Agreement {
  id: string;
  /** A marriage is a permanent alliance sealed by a wedding. */
  kind: 'pact' | 'alliance' | 'marriage';
  a: string;
  b: string;
  /** Round after which a pact expires. Alliances never expire. */
  expires: number | null;
}

export interface Proposal {
  id: string;
  kind: 'pact' | 'alliance' | 'betrothal' | 'fealty' | 'ransom';
  /** Ransom only: the captive and the price. */
  captive?: string;
  gold?: number;
  /** Fealty only: who would become the vassal. */
  vassal?: string;
  from: string;
  to: string;
  /** Betrothals only: the proposer's and the recipient's family cards, and who hosts the wedding. */
  fromCard?: string;
  toCard?: string;
  host?: string;
}

export interface Captive {
  id: string;
  /** The house the captive belongs to. */
  house: string;
  heldBy: string;
  /** A hostage (ward) rather than a prisoner of war: killing one is a worse crime. */
  hostage: boolean;
  name: string;
  isLord: boolean;
  /** The family card, kept so it can return home. Null for a captive lord. */
  card: FamilyCard | null;
}

export interface Betrothal {
  id: string;
  host: string;
  hostCard: string;
  guest: string;
  guestCard: string;
  /** Round in which the wedding fell due (both of age), or null while either is a child. */
  dueSince: number | null;
}

/** Who a guest sends to a wedding: their lord, a family card id, or nobody. */
export type Attendance = 'lord' | 'skip' | string;

export interface Wedding {
  id: string;
  betrothalId: string;
  host: string;
  guest: string;
  hostCard: string;
  guestCard: string;
  /** Players who owe attendance (allies of either house). */
  invited: string[];
  rsvp: Record<string, Attendance>;
  /** Secret: only the host can see this. */
  redWedding: boolean;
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
  betrothals: Betrothal[];
  weddings: Wedding[];
  /** Lords whose seat just fell, who may bend the knee to the conqueror to get it back. */
  captives: Captive[];
  yieldOffers: { player: string; to: string; seat: string; round: number }[];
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
  | { type: 'proposeBetrothal'; to: string; myCard: string; theirCard: string; iHost: boolean }
  | { type: 'breakBetrothal'; betrothalId: string }
  | { type: 'proposeFealty'; to: string; iBend: boolean }
  | { type: 'rebel' }
  | { type: 'executeCaptive'; captiveId: string }
  | { type: 'releaseCaptive'; captiveId: string }
  | { type: 'offerRansom'; captiveId: string; gold: number }
  | { type: 'installCaptive'; territory: string; captiveId: string }
  | { type: 'grantLand'; territory: string; vassal: string }
  | { type: 'holdWedding'; betrothalId: string; redWedding?: boolean }
  | { type: 'setRedWedding'; weddingId: string; on: boolean }
  | { type: 'rsvp'; weddingId: string; attend: Attendance }
  | { type: 'marryPolity'; territory: string; familyId: string }
  | { type: 'answer'; proposalId: string; accept: boolean }
  | { type: 'trade'; to: string; gold: number; grain: number }
  // muster
  | { type: 'place'; territory: string; count: number }
  | { type: 'buyLevies'; count: number }
  // orders
  | { type: 'setOrders'; orders: Order[] };
