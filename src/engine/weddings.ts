import { LORDS, TERRITORY } from './data';
import {
  changeHonour, gainDread, killCharacter, logEvent, nameOf, newId, player, RuleError,
} from './engine';
import type { Attendance, Betrothal, GameState, Player, Wedding } from './types';

const WEDDING_GOLD = 3;
const WEDDING_GRAIN = 2;
const BETROTHAL_GOLD = 1;
const RED_WEDDING_LEVIES = 5;

export const cardName = (p: Player, id: string) => p.family.find((f) => f.id === id)?.name ?? 'someone';

function isPromised(state: GameState, cardId: string) {
  return state.betrothals.some((b) => b.hostCard === cardId || b.guestCard === cardId);
}

export function assertFree(state: GameState, p: Player, cardId: string) {
  if (!p.family.some((f) => f.id === cardId)) throw new RuleError('Choose one of your family members');
  if (isPromised(state, cardId)) throw new RuleError(`${cardName(p, cardId)} is already betrothed`);
}

const bothAdults = (state: GameState, b: Betrothal) => {
  const h = player(state, b.host).family.find((f) => f.id === b.hostCard);
  const g = player(state, b.guest).family.find((f) => f.id === b.guestCard);
  return !!h && !!g && h.childRounds === 0 && g.childRounds === 0;
};

// ------------------------------------------------------------ betrothals

export function proposeBetrothal(state: GameState, from: Player, to: string, myCard: string, theirCard: string, iHost: boolean) {
  if (to === from.id) throw new RuleError('Choose another house');
  const other = player(state, to);
  if (other.out) throw new RuleError('That house is out of the game');
  assertFree(state, from, myCard);
  assertFree(state, other, theirCard);
  state.proposals.push({ id: newId(state, 'p'), kind: 'betrothal', from: from.id, to, fromCard: myCard, toCard: theirCard, host: iHost ? from.id : to });
  logEvent(state, `${nameOf(state, from.id)} proposes to betroth ${cardName(from, myCard)} to ${cardName(other, theirCard)} of ${LORDS[other.lord].house}.`);
}

export function acceptBetrothal(state: GameState, pr: { from: string; to: string; fromCard?: string; toCard?: string; host?: string }) {
  const a = player(state, pr.from), b = player(state, pr.to);
  assertFree(state, a, pr.fromCard!);
  assertFree(state, b, pr.toCard!);
  if (a.gold < BETROTHAL_GOLD || b.gold < BETROTHAL_GOLD) throw new RuleError('Both houses need 1 Gold for the betrothal');
  a.gold -= BETROTHAL_GOLD; b.gold -= BETROTHAL_GOLD;
  const hostIsA = pr.host === a.id;
  const betrothal: Betrothal = {
    id: newId(state, 'b'),
    host: hostIsA ? a.id : b.id, hostCard: hostIsA ? pr.fromCard! : pr.toCard!,
    guest: hostIsA ? b.id : a.id, guestCard: hostIsA ? pr.toCard! : pr.fromCard!,
    dueSince: null,
  };
  if (bothAdults(state, betrothal)) betrothal.dueSince = state.round;
  state.betrothals.push(betrothal);
  logEvent(state, `${cardName(a, pr.fromCard!)} and ${cardName(b, pr.toCard!)} are betrothed. ${nameOf(state, betrothal.host)} will host the wedding${betrothal.dueSince ? ', which is due now' : ' when both come of age'}.`);
}

export function breakBetrothal(state: GameState, p: Player, betrothalId: string) {
  const b = state.betrothals.find((x) => x.id === betrothalId && (x.host === p.id || x.guest === p.id));
  if (!b) throw new RuleError('No such betrothal');
  state.betrothals = state.betrothals.filter((x) => x !== b);
  const other = b.host === p.id ? b.guest : b.host;
  logEvent(state, `${nameOf(state, p.id)} breaks the betrothal with ${nameOf(state, other)}.`);
  changeHonour(state, p.id, -1, 'breaking a betrothal');
}

/** Called each harvest: weddings fall due, and late hosts lose Honour. */
export function updateBetrothals(state: GameState) {
  for (const b of [...state.betrothals]) {
    const host = player(state, b.host), guest = player(state, b.guest);
    if (host.out || guest.out || !host.family.some((f) => f.id === b.hostCard) || !guest.family.some((f) => f.id === b.guestCard)) {
      state.betrothals = state.betrothals.filter((x) => x !== b);
      logEvent(state, `The betrothal between ${nameOf(state, b.host)} and ${nameOf(state, b.guest)} is void.`);
      continue;
    }
    if (b.dueSince === null) {
      if (bothAdults(state, b)) {
        b.dueSince = state.round;
        logEvent(state, `${cardName(host, b.hostCard)} and ${cardName(guest, b.guestCard)} have come of age. ${nameOf(state, b.host)} must hold the wedding this round.`);
      }
    } else if (state.round > b.dueSince) {
      changeHonour(state, b.host, -1, 'a wedding long overdue');
    }
  }
}

// ------------------------------------------------------------ weddings

export function holdWedding(state: GameState, p: Player, betrothalId: string, redWedding: boolean) {
  const b = state.betrothals.find((x) => x.id === betrothalId);
  if (!b || b.host !== p.id) throw new RuleError('Only the hosting house can hold this wedding');
  if (b.dueSince === null) throw new RuleError('Both must come of age first');
  if (state.weddings.some((w) => w.betrothalId === b.id)) throw new RuleError('That wedding is already arranged');
  const seat = LORDS[p.lord].seat;
  if (state.territories[seat].owner !== p.id) throw new RuleError(`You must hold ${TERRITORY[seat].name} to host a wedding`);
  if (p.gold < WEDDING_GOLD || p.grain < WEDDING_GRAIN) throw new RuleError(`A wedding costs ${WEDDING_GOLD} Gold and ${WEDDING_GRAIN} Grain`);
  if (redWedding) assertCanRedWedding(p);
  p.gold -= WEDDING_GOLD; p.grain -= WEDDING_GRAIN;
  const accursed = p.marks.includes('accursed');
  const friendsOf = (id: string) => state.agreements
    .filter((g) => g.kind !== 'pact' && (g.a === id || g.b === id))
    .map((g) => (g.a === id ? g.b : g.a));
  const invited = accursed ? [] : [...new Set([...friendsOf(b.host), ...friendsOf(b.guest)])]
    .filter((id) => id !== b.host && id !== b.guest && !player(state, id).out);
  const wedding: Wedding = {
    id: newId(state, 'w'), betrothalId: b.id, host: b.host, guest: b.guest,
    hostCard: b.hostCard, guestCard: b.guestCard, invited, rsvp: { [b.guest]: 'skip' }, redWedding,
  };
  state.weddings.push(wedding);
  const guest = player(state, b.guest);
  logEvent(state, `${nameOf(state, p.id)} will hold the wedding of ${cardName(p, b.hostCard)} and ${cardName(guest, b.guestCard)} at ${TERRITORY[seat].name} at the end of the council.${invited.length ? ` Owed guests: ${invited.map((id) => nameOf(state, id)).join(', ')}.` : ''}`);
}

function assertCanRedWedding(p: Player) {
  const t = LORDS[p.lord].temperament;
  if (t === 'oathbound' || t === 'just') throw new RuleError(`${p.lordName} would never break guest right`);
}

export function setRedWedding(state: GameState, p: Player, weddingId: string, on: boolean) {
  const w = state.weddings.find((x) => x.id === weddingId && x.host === p.id);
  if (!w) throw new RuleError('You are not hosting that wedding');
  if (on) assertCanRedWedding(p);
  w.redWedding = on;
}

export function rsvp(state: GameState, p: Player, weddingId: string, attend: Attendance) {
  const w = state.weddings.find((x) => x.id === weddingId);
  if (!w || (w.guest !== p.id && !w.invited.includes(p.id))) throw new RuleError('You are not invited to that wedding');
  if (attend !== 'lord' && attend !== 'skip') {
    if (!p.family.some((f) => f.id === attend)) throw new RuleError('Choose one of your family members');
    if (attend === w.guestCard) throw new RuleError('They are already attending as the betrothed');
  }
  w.rsvp[p.id] = attend;
  logEvent(state, attend === 'skip'
    ? `${nameOf(state, p.id)} will not attend the wedding.`
    : `${nameOf(state, p.id)} sends ${attend === 'lord' ? p.lordName : cardName(p, attend)} to the wedding.`);
}

/** Resolve every wedding at the end of the council. */
export function resolveWeddings(state: GameState) {
  for (const w of state.weddings) {
    const host = player(state, w.host);
    const guest = player(state, w.guest);
    const betrothal = state.betrothals.find((b) => b.id === w.betrothalId);
    if (!betrothal || host.out || guest.out) continue;
    state.betrothals = state.betrothals.filter((b) => b !== betrothal);
    const seat = state.territories[LORDS[host.lord].seat];

    // Everyone present under the host's roof, by house.
    const present: { playerId: string; who: Attendance }[] = [{ playerId: guest.id, who: w.guestCard }];
    for (const id of [w.guest, ...w.invited]) {
      const a = w.rsvp[id] ?? 'skip';
      if (a !== 'skip' && (a === 'lord' || player(state, id).family.some((f) => f.id === a))) present.push({ playerId: id, who: a });
    }

    const canRed = w.redWedding && seat.owner === host.id && seat.levies >= RED_WEDDING_LEVIES;
    if (w.redWedding && !canRed) logEvent(state, `${nameOf(state, host.id)} lacked the men at ${TERRITORY[seat.id].name} to do what was planned. The wedding goes ahead.`);

    if (canRed) {
      logEvent(state, `THE RED WEDDING. At the feast in ${TERRITORY[seat.id].name}, ${nameOf(state, host.id)}'s men turn on their guests.`);
      for (const { playerId, who } of present) killCharacter(state, playerId, who, `murdered at the Red Wedding`);
      const before = host.honour;
      host.honour = 0;
      logEvent(state, `${nameOf(state, host.id)} loses ${before} Honour and is Accursed: anyone may attack them without shame, and no one will come to their weddings again.`);
      gainDread(state, host.id, 3, 'the Red Wedding');
      if (!host.marks.includes('accursed')) host.marks.push('accursed');
      const victims = new Set(present.map((x) => x.playerId));
      state.agreements = state.agreements.filter((g) => !((g.a === host.id && victims.has(g.b)) || (g.b === host.id && victims.has(g.a))));
      state.betrothals = state.betrothals.filter((b) => !((b.host === host.id && victims.has(b.guest)) || (b.guest === host.id && victims.has(b.host))));
      continue;
    }

    // A true wedding: the guest's child joins the host's house, and the houses are bound.
    const spouse = guest.family.find((f) => f.id === w.guestCard);
    guest.family = guest.family.filter((f) => f.id !== w.guestCard);
    logEvent(state, `${cardName(host, w.hostCard)} weds ${spouse?.name ?? 'their betrothed'} at ${TERRITORY[seat.id].name}. ${LORDS[host.lord].house} and ${LORDS[guest.lord].house} are bound by marriage.`);
    state.agreements = state.agreements.filter((g) => !((g.a === host.id && g.b === guest.id) || (g.a === guest.id && g.b === host.id)));
    state.agreements.push({ id: newId(state, 'a'), kind: 'marriage', a: host.id, b: guest.id, expires: null });
    changeHonour(state, host.id, 1, 'a wedding sealed');
    changeHonour(state, guest.id, 1, 'a wedding sealed');
    for (const id of w.invited) {
      if ((w.rsvp[id] ?? 'skip') === 'skip') changeHonour(state, id, -1, `snubbing the wedding at ${TERRITORY[seat.id].name}`);
    }
  }
  state.weddings = [];
}

// ------------------------------------------------------------ marrying into a neutral polity

export function marryPolity(state: GameState, p: Player, territory: string, familyId: string) {
  const t = state.territories[territory];
  if (!t || t.owner !== null || t.boundTo !== null) throw new RuleError('That house is not free to marry');
  if (territory === 'kings_landing') throw new RuleError('The Crown does not marry into lesser houses');
  assertFree(state, p, familyId);
  const card = p.family.find((f) => f.id === familyId)!;
  if (card.childRounds > 0) throw new RuleError(`${card.name} is still a child`);
  if (p.marks.includes('accursed')) throw new RuleError('No house will marry into an Accursed family');
  if (p.gold < WEDDING_GOLD || p.grain < WEDDING_GRAIN) throw new RuleError(`A wedding costs ${WEDDING_GOLD} Gold and ${WEDDING_GRAIN} Grain`);
  p.gold -= WEDDING_GOLD; p.grain -= WEDDING_GRAIN;
  p.family = p.family.filter((f) => f !== card);
  Object.assign(t, { boundTo: p.id, bond: 'kin' });
  logEvent(state, `${card.name} of ${LORDS[p.lord].house} weds into House ${TERRITORY[territory].house}. ${TERRITORY[territory].name} is now allied to ${nameOf(state, p.id)}.`);
  changeHonour(state, p.id, 1, 'a wedding sealed');
}
