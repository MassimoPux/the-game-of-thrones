import { LORDS, TERRITORY } from './data';
import { changeHonour, heldBy, logEvent, nameOf, newId, player, RuleError } from './engine';
import { d6 } from './rng';
import type { GameState, Player, TerritoryState } from './types';

/** Players sworn to this player. */
export const vassalsOf = (state: GameState, liegeId: string) => state.players.filter((p) => p.liege === liegeId && !p.out);

/** Land that counts toward a player's victory: their own plus their vassal players'. */
export function realmSize(state: GameState, playerId: string) {
  return heldBy(state, playerId).length + vassalsOf(state, playerId).reduce((n, v) => n + heldBy(state, v.id).length, 0);
}

/** True if a march by this player into this territory joins friends rather than attacking them. */
export function sameRealm(state: GameState, playerId: string, t: TerritoryState) {
  const holder = t.owner;
  if (!holder || holder === playerId) return false;
  return player(state, holder).liege === playerId || player(state, playerId).liege === holder;
}

/** Levies a liege may call from one of a vassal player's territories this round. */
export const bannerShare = (levies: number) => Math.floor(levies / 2);

// ------------------------------------------------------------ fealty

function assertCanSwear(state: GameState, vassal: Player, liege: Player) {
  if (vassal.id === liege.id) throw new RuleError('Choose another house');
  if (vassal.out || liege.out) throw new RuleError('That house is out of the game');
  if (vassal.liege) throw new RuleError(`${vassal.name} is already sworn to another lord`);
  if (liege.liege) throw new RuleError(`${liege.name} is a vassal and cannot take vassals of their own`);
  if (vassalsOf(state, vassal.id).length) throw new RuleError(`${vassal.name} has vassals of their own and cannot bend the knee`);
}

/** Propose fealty: either offering to bend the knee, or demanding that another house does. */
export function proposeFealty(state: GameState, from: Player, to: string, iBend: boolean) {
  const other = player(state, to);
  const vassal = iBend ? from : other;
  const liege = iBend ? other : from;
  assertCanSwear(state, vassal, liege);
  state.proposals.push({ id: newId(state, 'p'), kind: 'fealty', from: from.id, to, vassal: vassal.id });
  logEvent(state, iBend
    ? `${nameOf(state, from.id)} offers to bend the knee to ${nameOf(state, to)}.`
    : `${nameOf(state, from.id)} demands that ${nameOf(state, to)} bend the knee.`);
}

export function acceptFealty(state: GameState, pr: { from: string; to: string; vassal?: string }) {
  const vassal = player(state, pr.vassal!);
  const liege = player(state, pr.vassal === pr.from ? pr.to : pr.from);
  assertCanSwear(state, vassal, liege);
  vassal.liege = liege.id;
  // Agreements between them are folded into the oath.
  state.agreements = state.agreements.filter((g) => !((g.a === vassal.id && g.b === liege.id) || (g.a === liege.id && g.b === vassal.id)) || g.kind === 'marriage');
  logEvent(state, `${nameOf(state, vassal.id)} bends the knee to ${nameOf(state, liege.id)}.`);
  // A lord whose seat was just taken by this liege gets it back.
  const offer = state.yieldOffers.find((y) => y.player === vassal.id && y.to === liege.id);
  if (offer) {
    const seat = state.territories[offer.seat];
    if (seat.owner === liege.id) {
      Object.assign(seat, { owner: vassal.id, status: 'core', bond: null, boundTo: null });
      logEvent(state, `${nameOf(state, liege.id)} returns ${TERRITORY[offer.seat].name} to ${nameOf(state, vassal.id)} as a sworn vassal.`);
    }
  }
  state.yieldOffers = state.yieldOffers.filter((y) => y.player !== vassal.id);
}

// ------------------------------------------------------------ rebellion and release

export function rebel(state: GameState, vassal: Player, reason = 'rises in rebellion') {
  if (!vassal.liege) throw new RuleError('You are not sworn to anyone');
  const liege = player(state, vassal.liege);
  vassal.liege = null;
  logEvent(state, `${nameOf(state, vassal.id)} ${reason} against ${nameOf(state, liege.id)}.`);
  if (liege.honour < vassal.honour) logEvent(state, `Rising against a lord of less Honour is no shame.`);
  else changeHonour(state, vassal.id, -2, 'rebelling against their liege');
  // Polities held by fear test the rebel's grip at once.
  for (const t of Object.values(state.territories)) {
    const fearBound = t.bond === 'dread' && ((t.owner === vassal.id && t.status === 'vassal') || (t.owner === null && t.boundTo === vassal.id));
    if (!fearBound || vassal.dread >= 3) continue;
    const roll = d6(state);
    if (roll + vassal.dread < 6) {
      logEvent(state, `${TERRITORY[t.id].name} breaks free of ${nameOf(state, vassal.id)} amid the rebellion (rolled ${roll}).`);
      Object.assign(t, { owner: null, status: null, bond: null, boundTo: null });
    }
  }
}

/** A liege who attacks their own vassal breaks their oath and frees them. */
export function releaseByBetrayal(state: GameState, liege: Player, vassal: Player) {
  vassal.liege = null;
  logEvent(state, `${nameOf(state, liege.id)} attacks their own sworn vassal ${nameOf(state, vassal.id)}, who is released from fealty.`);
  changeHonour(state, liege.id, -2, 'attacking a sworn vassal');
}

/** Liege installs a vassal player as lord of land the liege conquered. */
export function installVassalPlayer(state: GameState, liege: Player, territory: string, vassalId: string) {
  const t = state.territories[territory];
  const vassal = player(state, vassalId);
  if (!t || t.owner !== liege.id || t.status !== 'conquered') throw new RuleError('You can only grant land you conquered');
  if (vassal.liege !== liege.id) throw new RuleError(`${vassal.name} must already be your sworn vassal`);
  Object.assign(t, { owner: vassal.id, status: 'core', bond: null, boundTo: null });
  logEvent(state, `${nameOf(state, liege.id)} grants ${TERRITORY[territory].name} to their vassal ${nameOf(state, vassal.id)}.`);
}

/** Half of a vassal's Gold income goes to their liege. */
export function payTribute(state: GameState, vassal: Player, goldIncome: number) {
  if (!vassal.liege) return 0;
  const tribute = Math.floor(goldIncome / 2);
  if (tribute > 0) {
    player(state, vassal.liege).gold += tribute;
    logEvent(state, `${nameOf(state, vassal.id)} pays ${tribute} Gold tribute to ${nameOf(state, vassal.liege)}.`);
  }
  return tribute;
}

export const seatOf = (p: Player) => LORDS[p.lord].seat;
