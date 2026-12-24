import raw from './territories.json';
import type { FamilyCard, LordId, Temperament } from './types';

export interface TerritoryDef {
  id: string;
  name: string;
  house: string;
  region: string;
  fertility: number;
  population: number;
  notes: string;
  borders: string[];
  seas: string[];
}

export const TERRITORIES: TerritoryDef[] = raw.territories;
export const TERRITORY: Record<string, TerritoryDef> = Object.fromEntries(
  TERRITORIES.map((t) => [t.id, t]),
);
export const REGION_BONUS: Record<string, number> = raw.regions;
export const SEA_ZONES: Record<string, string[]> = raw.seaZones;

export const KINGS_LANDING = 'kings_landing';
export const ROBERT_DIES_ROUND = 5;

/** Extra Gold that can't be raided or razed. */
export const GOLD_MINES: Record<string, number> = { casterly_rock: 3, golden_tooth: 1 };

/** Defender bonus on the highest die from terrain or castle walls. */
export const DEFENCE_BONUS: Record<string, number> = {
  winterfell: 1, dreadfort: 1, riverrun: 1, the_twins: 1, the_eyrie: 1, pyke: 1,
  casterly_rock: 1, dragonstone: 1, highgarden: 1, sunspear: 1, kings_landing: 1,
  the_neck: 1, storms_end: 2,
};

export const FLEET_TERRITORIES = ['white_harbor', 'dragonstone', 'oldtown', 'the_arbor'];

export interface LordDef {
  id: LordId;
  name: string;
  house: string;
  color: string;
  temperament: Temperament;
  honour: number;
  dread: number;
  seat: string;
  vassals: string[];
  seatLevies: number;
  /** Region whose neutral houses see this lord as their traditional liege. */
  liegeOf: string | null;
  fleet: boolean;
  /** Lords with a claim are exempt from the rebellion penalty for attacking King's Landing. */
  claimant: boolean;
  family: Omit<FamilyCard, 'id'>[];
  perk: string;
  drawback: string;
}

const fam = (name: string, childRounds = 0) => ({ name, childRounds });

export const LORDS: Record<LordId, LordDef> = {
  stark: {
    id: 'stark', name: 'Eddard Stark', house: 'Stark', color: '#8a9bb0', temperament: 'oathbound',
    honour: 5, dread: 0, seat: 'winterfell', vassals: ['white_harbor', 'last_hearth'], seatLevies: 4,
    liegeOf: 'north', fleet: false, claimant: false,
    family: [fam('Robb', 2), fam('Sansa', 5), fam('Arya', 7), fam('Bran', 9), fam('Rickon', 13)],
    perk: 'Polities bound to him by Honour always pass loyalty rolls.',
    drawback: 'Oathbound: Honour losses are doubled.',
  },
  bolton: {
    id: 'bolton', name: 'Roose Bolton', house: 'Bolton', color: '#b05a6a', temperament: 'ruthless',
    honour: 1, dread: 3, seat: 'dreadfort', vassals: ['barrowton', 'the_rills'], seatLevies: 4,
    liegeOf: null, fleet: false, claimant: false,
    family: [fam('Domeric')],
    perk: 'Ruthless: Honour losses are halved and crimes give extra Dread.',
    drawback: 'Starts surrounded by Stark lands.',
  },
  tully: {
    id: 'tully', name: 'Hoster Tully', house: 'Tully', color: '#3f6fb5', temperament: 'pragmatic',
    honour: 3, dread: 0, seat: 'riverrun', vassals: ['seagard', 'maidenpool'], seatLevies: 4,
    liegeOf: 'riverlands', fleet: false, claimant: false,
    family: [fam('Edmure'), fam('Brynden')],
    perk: "+1 Gold whenever another player's army marches into the Riverlands.",
    drawback: 'Borders everyone.',
  },
  frey: {
    id: 'frey', name: 'Walder Frey', house: 'Frey', color: '#7d7a6a', temperament: 'ruthless',
    honour: 0, dread: 2, seat: 'the_twins', vassals: [], seatLevies: 6,
    liegeOf: null, fleet: false, claimant: false,
    family: [fam('Stevron'), fam('Ryman'), fam('Lothar'), fam('Black Walder'), fam('Roslin', 1), fam('Walda', 2)],
    perk: 'Any other army that marches into or out of The Twins pays him 1 Gold.',
    drawback: 'Only one territory and Honour 0.',
  },
  arryn: {
    id: 'arryn', name: 'Jon Arryn', house: 'Arryn', color: '#6fa8d6', temperament: 'oathbound',
    honour: 4, dread: 0, seat: 'the_eyrie', vassals: ['gulltown', 'hearts_home'], seatLevies: 4,
    liegeOf: 'vale', fleet: false, claimant: false,
    family: [fam('Robert Arryn', 10)],
    perk: 'Hand of the King (not yet implemented).',
    drawback: 'Oathbound: Honour losses are doubled.',
  },
  greyjoy: {
    id: 'greyjoy', name: 'Balon Greyjoy', house: 'Greyjoy', color: '#2f3a3f', temperament: 'pragmatic',
    honour: 1, dread: 2, seat: 'pyke', vassals: ['harlaw', 'great_wyk'], seatLevies: 4,
    liegeOf: 'iron_islands', fleet: true, claimant: false,
    family: [fam('Asha'), fam('Victarion'), fam('Euron')],
    perk: 'Fleet: moves by sea. Raids take double loot.',
    drawback: 'Heir Theon starts as a hostage at Winterfell if Eddard Stark is in the game.',
  },
  lannister: {
    id: 'lannister', name: 'Tywin Lannister', house: 'Lannister', color: '#c9a227', temperament: 'ruthless',
    honour: 1, dread: 4, seat: 'casterly_rock', vassals: ['crakehall', 'golden_tooth'], seatLevies: 4,
    liegeOf: 'westerlands', fleet: false, claimant: false,
    family: [fam('Tyrion'), fam('Kevan'), fam('Cersei')],
    perk: 'Richest house: gold mines at Casterly Rock and the Golden Tooth.',
    drawback: 'Dread drawbacks.',
  },
  stannis: {
    id: 'stannis', name: 'Stannis Baratheon', house: 'Baratheon of Dragonstone', color: '#9b59b6', temperament: 'just',
    honour: 4, dread: 1, seat: 'dragonstone', vassals: ['crackclaw_point', 'masseys_hook'], seatLevies: 4,
    liegeOf: 'crownlands', fleet: true, claimant: true,
    family: [fam('Shireen', 6)],
    perk: "Fleet: moves by sea. Claim: attacking King's Landing is not rebellion.",
    drawback: 'Poorest start.',
  },
  tyrell: {
    id: 'tyrell', name: 'Olenna Tyrell', house: 'Tyrell', color: '#4f9a4f', temperament: 'pragmatic',
    honour: 2, dread: 1, seat: 'highgarden', vassals: ['the_arbor', 'horn_hill'], seatLevies: 4,
    liegeOf: 'reach', fleet: false, claimant: false,
    family: [fam('Mace'), fam('Willas'), fam('Garlan'), fam('Loras'), fam('Margaery', 1)],
    perk: 'Breadbasket of the realm.',
    drawback: 'No lord bonus in battle (not yet relevant).',
  },
  renly: {
    id: 'renly', name: 'Renly Baratheon', house: "Baratheon of Storm's End", color: '#f0e6a8', temperament: 'pragmatic',
    honour: 3, dread: 0, seat: 'storms_end', vassals: ['tarth', 'blackhaven'], seatLevies: 4,
    liegeOf: 'stormlands', fleet: false, claimant: true,
    family: [],
    perk: "+1 levy per alliance each round. Claim: attacking King's Landing is not rebellion.",
    drawback: 'No heir.',
  },
  martell: {
    id: 'martell', name: 'Doran Martell', house: 'Martell', color: '#e06a2b', temperament: 'pragmatic',
    honour: 3, dread: 0, seat: 'sunspear', vassals: ['godsgrace', 'starfall'], seatLevies: 4,
    liegeOf: 'dorne', fleet: false, claimant: false,
    family: [fam('Arianne'), fam('Quentyn'), fam('Trystane', 4), fam('Oberyn')],
    perk: 'Attackers in Dorne roll one fewer die.',
    drawback: "Can't march outside Dorne in rounds 1 and 2.",
  },
};

/** Theon Greyjoy: Ned's ward if Stark is in the game, otherwise at home on Pyke. */
export const THEON = { name: 'Theon', childRounds: 0 };

export const LORD_IDS = Object.keys(LORDS) as LordId[];
