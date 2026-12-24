import { LORDS, TERRITORY } from './data';
import {
  changeHonour, controls, gainDread, heldBy, killCharacter, logEvent, nameOf, newId, player, RuleError,
} from './engine';
import { d6 } from './rng';
import type { Captive, GameState, Player } from './types';

/** 'lord' or a family card id. */
export type CharId = string;

export function charName(p: Player, who: CharId) {
  return who === 'lord' ? p.lordName : p.family.find((f) => f.id === who)?.name ?? 'someone';
}

/** Characters of this house standing at a territory (captives excluded). */
export function charactersAt(p: Player, territory: string): CharId[] {
  return Object.entries(p.locations).filter(([, at]) => at === territory).map(([who]) => who);
}

/** Can this character lead an army out of this territory? */
export function assertCanLead(p: Player, who: CharId, from: string) {
  if (p.locations[who] !== from) throw new RuleError(`${charName(p, who)} is not at ${TERRITORY[from].name}`);
  if (who !== 'lord') {
    const card = p.family.find((f) => f.id === who);
    if (!card) throw new RuleError('Unknown family member');
    if (card.childRounds > 0) throw new RuleError(`${card.name} is too young to lead an army`);
  }
}

/** Battle bonus for a side led by one of its characters. House Tyrell never gets it. */
export const commandBonus = (p: Player | null, present: boolean) => (p && present && p.lord !== 'tyrell' ? 1 : 0);

/** Send a character somewhere safe: their seat if held, else any land they hold. */
export function flee(state: GameState, p: Player, who: CharId) {
  const seat = LORDS[p.lord].seat;
  const safe = controls(state.territories[seat], p.id) && state.territories[seat].owner === p.id ? seat : heldBy(state, p.id)[0]?.id;
  if (safe) p.locations[who] = safe;
  else delete p.locations[who];
}

/**
 * A character whose army was destroyed, or whose territory fell around them:
 * 1-2 killed, 3-4 captured (by a player), 5-6 escape.
 */
export function fate(state: GameState, p: Player, who: CharId, where: string, captor: string | null) {
  if (p.out) return;
  const roll = d6(state);
  const name = charName(p, who);
  if (roll <= 2) {
    killCharacter(state, p.id, who, `killed in the fighting at ${TERRITORY[where].name}`);
    return;
  }
  if (roll <= 4 && captor) {
    capture(state, p, who, captor, false);
    logEvent(state, `${name} of ${LORDS[p.lord].house} is taken captive by ${nameOf(state, captor)} at ${TERRITORY[where].name}.`);
    return;
  }
  flee(state, p, who);
  logEvent(state, `${name} of ${LORDS[p.lord].house} escapes from ${TERRITORY[where].name}.`);
}

export function capture(state: GameState, p: Player, who: CharId, captor: string, hostage: boolean) {
  delete p.locations[who];
  const c: Captive = { id: newId(state, 'c'), house: p.id, heldBy: captor, hostage, name: charName(p, who), card: null, isLord: who === 'lord' };
  if (who === 'lord') p.lordCaptive = true;
  else {
    const card = p.family.find((f) => f.id === who)!;
    c.card = card;
    p.family = p.family.filter((f) => f !== card);
    state.betrothals = state.betrothals.filter((b) => b.hostCard !== who && b.guestCard !== who);
  }
  state.captives.push(c);
  return c;
}

function takeCaptive(state: GameState, captor: Player, captiveId: string) {
  const c = state.captives.find((x) => x.id === captiveId && x.heldBy === captor.id);
  if (!c) throw new RuleError('You do not hold that captive');
  state.captives = state.captives.filter((x) => x !== c);
  return c;
}

function returnHome(state: GameState, c: Captive) {
  const house = player(state, c.house);
  if (house.out) return;
  if (c.isLord) { house.lordCaptive = false; flee(state, house, 'lord'); return; }
  house.family.push(c.card!);
  flee(state, house, c.card!.id);
}

// ------------------------------------------------------------ captive actions (council, free)

export function executeCaptive(state: GameState, captor: Player, captiveId: string) {
  const c = takeCaptive(state, captor, captiveId);
  const house = player(state, c.house);
  logEvent(state, `${nameOf(state, captor.id)} executes ${c.name} of ${LORDS[house.lord].house}.`);
  if (c.hostage) {
    changeHonour(state, captor.id, -2, 'killing a hostage');
    gainDread(state, captor.id, 2, 'killing a hostage');
  } else {
    if (LORDS[captor.lord].temperament !== 'just') changeHonour(state, captor.id, -1, 'executing a captive');
    gainDread(state, captor.id, 1, 'executing a captive');
  }
  if (c.isLord) {
    house.lordCaptive = false;
    killCharacter(state, house.id, 'lord', 'beheaded');
  }
}

export function releaseCaptive(state: GameState, captor: Player, captiveId: string) {
  const c = takeCaptive(state, captor, captiveId);
  returnHome(state, c);
  logEvent(state, `${nameOf(state, captor.id)} releases ${c.name}.`);
  changeHonour(state, captor.id, 1, 'showing mercy to a captive');
}

export function offerRansom(state: GameState, captor: Player, captiveId: string, gold: number) {
  const c = state.captives.find((x) => x.id === captiveId && x.heldBy === captor.id);
  if (!c) throw new RuleError('You do not hold that captive');
  if (!Number.isInteger(gold) || gold < 1) throw new RuleError('Name a price of at least 1 Gold');
  state.proposals.push({ id: newId(state, 'p'), kind: 'ransom', from: captor.id, to: c.house, captive: c.id, gold });
  logEvent(state, `${nameOf(state, captor.id)} offers to ransom ${c.name} back to ${nameOf(state, c.house)} for ${gold} Gold.`);
}

export function acceptRansom(state: GameState, pr: { from: string; to: string; captive?: string; gold?: number }) {
  const captor = player(state, pr.from), house = player(state, pr.to);
  const c = state.captives.find((x) => x.id === pr.captive && x.heldBy === captor.id);
  if (!c) throw new RuleError('That captive is no longer held');
  if (house.gold < pr.gold!) throw new RuleError(`The ransom is ${pr.gold} Gold`);
  house.gold -= pr.gold!; captor.gold += pr.gold!;
  state.captives = state.captives.filter((x) => x !== c);
  returnHome(state, c);
  logEvent(state, `${nameOf(state, house.id)} pays ${pr.gold} Gold and ${c.name} comes home.`);
  changeHonour(state, captor.id, 1, 'ransoming a captive fairly');
}

/** Install a captive as lord of conquered land, ruling for you out of fear. */
export function installCaptive(state: GameState, captor: Player, territory: string, captiveId: string) {
  const t = state.territories[territory];
  if (!t || t.owner !== captor.id || t.status !== 'conquered') throw new RuleError('You can only install a lord in land you conquered');
  const c = state.captives.find((x) => x.id === captiveId && x.heldBy === captor.id);
  if (!c) throw new RuleError('You do not hold that captive');
  if (c.isLord) throw new RuleError('A ruling lord will not serve you');
  state.captives = state.captives.filter((x) => x !== c);
  Object.assign(t, { status: 'vassal', bond: 'dread' });
  logEvent(state, `${nameOf(state, captor.id)} makes their captive ${c.name} lord of ${TERRITORY[territory].name}, bound by fear.`);
}

/** Captives held by a house that is out of the game go free. */
export function freeOrphanedCaptives(state: GameState) {
  for (const c of [...state.captives]) {
    if (player(state, c.heldBy).out) {
      state.captives = state.captives.filter((x) => x !== c);
      returnHome(state, c);
      logEvent(state, `${c.name} goes free.`);
    }
  }
}
