import {
  DEFENCE_BONUS, FLEET_TERRITORIES, THEON, GOLD_MINES, KINGS_LANDING, LORDS, REGION_BONUS,
  ROBERT_DIES_ROUND, SEA_ZONES, TERRITORIES, TERRITORY,
} from './data';
import { d6 } from './rng';
import {
  acceptBetrothal, assertFree, breakBetrothal, holdWedding, marryPolity, proposeBetrothal,
  resolveWeddings, rsvp, setRedWedding, updateBetrothals,
} from './weddings';
import {
  acceptFealty, bannerShare, installVassalPlayer, payTribute, proposeFealty, realmSize, rebel,
  releaseByBetrayal, sameRealm, seatOf,
} from './vassals';
import {
  acceptRansom, assertCanLead, capture, charactersAt, commandBonus, executeCaptive, fate, flee,
  freeOrphanedCaptives, installCaptive, offerRansom, releaseCaptive,
} from './characters';
import type {
  Action, Bond, GameState, LordId, Order, Player, TerritoryState,
} from './types';

export class RuleError extends Error {}

const NEUTRAL_START = 2;
const NEUTRAL_CAP = 4;
const KL_START = 8;
const KL_CAP = 8;
const VASSAL_LEVIES = 2;
const LEVY_COST = 2;

// ---------------------------------------------------------------- setup

export interface NewPlayer { id: string; name: string; lord: LordId }

export function createGame(id: string, players: NewPlayer[], opts: { seed: number; victoryTarget?: number }): GameState {
  const territories: Record<string, TerritoryState> = {};
  for (const t of TERRITORIES) {
    territories[t.id] = {
      id: t.id, owner: null, status: null, bond: null, boundTo: null,
      levies: t.id === KINGS_LANDING ? KL_START : NEUTRAL_START,
      ruinF: 0, ruinP: 0, razeCooldown: 0,
    };
  }
  const state: GameState = {
    id, seed: opts.seed, round: 0, phase: 'council',
    victoryTarget: opts.victoryTarget ?? 20, robertAlive: true,
    players: [], territories, orders: {}, agreements: [], proposals: [], betrothals: [], weddings: [], yieldOffers: [], captives: [],
    log: [], winners: [], nextId: 1,
  };
  const used = new Set<LordId>();
  for (const p of players) {
    if (used.has(p.lord)) throw new RuleError(`${LORDS[p.lord].name} was picked twice`);
    used.add(p.lord);
    const lord = LORDS[p.lord];
    state.players.push({
      id: p.id, name: p.name, lord: p.lord, lordName: lord.name, liege: null, marks: [], locations: {}, lordCaptive: false, gold: 5, grain: 5,
      honour: lord.honour, dread: lord.dread,
      family: lord.family.map((f) => ({ ...f, id: newId(state, 'f') })),
      musterPool: 0, usedDiplomacy: false, ready: false, out: false,
    });
    const added = state.players[state.players.length - 1];
    added.locations = Object.fromEntries([['lord', lord.seat], ...added.family.map((f) => [f.id, lord.seat])]);
    const seat = territories[lord.seat];
    Object.assign(seat, { owner: p.id, status: 'core', bond: null, levies: lord.seatLevies });
    for (const v of lord.vassals) {
      Object.assign(territories[v], { owner: p.id, status: 'vassal', bond: bestBondFor(lord.honour, lord.dread), levies: VASSAL_LEVIES });
    }
  }
  const greyjoy = state.players.find((p) => p.lord === 'greyjoy');
  const stark = state.players.find((p) => p.lord === 'stark');
  if (greyjoy) {
    const theon = { ...THEON, id: newId(state, 'f') };
    greyjoy.family.unshift(theon);
    greyjoy.locations[theon.id] = LORDS.greyjoy.seat;
    if (stark) capture(state, greyjoy, theon.id, stark.id, true);
  }
  startRound(state);
  return state;
}

export function newId(state: GameState, prefix: string) {
  return `${prefix}${state.nextId++}`;
}

function bestBondFor(honour: number, dread: number): Bond {
  return honour >= dread ? 'honour' : 'dread';
}

// ---------------------------------------------------------------- helpers

export function player(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new RuleError('Unknown player');
  return p;
}

function log(state: GameState, text: string) {
  state.log.push({ round: state.round, text });
}
export const logEvent = log;

export function nameOf(state: GameState, playerId: string) {
  const p = player(state, playerId);
  return `${p.name} (${LORDS[p.lord].house})`;
}

const tName = (id: string) => TERRITORY[id].name;

export function heldBy(state: GameState, playerId: string) {
  return Object.values(state.territories).filter((t) => t.owner === playerId);
}

function hasFleet(state: GameState, playerId: string) {
  const p = player(state, playerId);
  return LORDS[p.lord].fleet || FLEET_TERRITORIES.some((t) => state.territories[t].owner === playerId);
}

export function canReach(state: GameState, playerId: string, from: string, to: string) {
  const def = TERRITORY[from];
  if (def.borders.includes(to)) return true;
  if (!hasFleet(state, playerId)) return false;
  return def.seas.some((z) => SEA_ZONES[z].includes(to));
}

function adjacentToHeld(state: GameState, playerId: string, territory: string) {
  return heldBy(state, playerId).some((t) => canReach(state, playerId, t.id, territory));
}

function atWarAllowed(state: GameState, a: string, b: string) {
  return !state.agreements.some((g) => (g.a === a && g.b === b) || (g.a === b && g.b === a));
}

/** Apply an Honour change, scaled by temperament for losses. */
export function changeHonour(state: GameState, playerId: string, delta: number, reason: string) {
  const p = player(state, playerId);
  const t = LORDS[p.lord].temperament;
  let d = delta;
  if (delta < 0 && t === 'oathbound') d = delta * 2;
  if (delta < 0 && t === 'ruthless') d = -Math.max(1, Math.floor(-delta / 2));
  const before = p.honour;
  p.honour = clamp(p.honour + d, 0, 5);
  if (p.honour !== before) log(state, `${nameOf(state, playerId)} ${d > 0 ? 'gains' : 'loses'} ${Math.abs(p.honour - before)} Honour: ${reason}.`);
}

/** Apply a Dread gain from a crime; ruthless lords gain one extra. */
export function gainDread(state: GameState, playerId: string, amount: number, reason: string) {
  const p = player(state, playerId);
  const extra = LORDS[p.lord].temperament === 'ruthless' ? 1 : 0;
  const before = p.dread;
  p.dread = clamp(p.dread + amount + extra, 0, 5);
  if (p.dread !== before) log(state, `${nameOf(state, playerId)} gains ${p.dread - before} Dread: ${reason}.`);
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function trackFor(p: Player, bond: Bond | null) {
  if (bond === 'honour') return p.honour;
  if (bond === 'dread') return p.dread;
  return Math.max(p.honour, p.dread) + 1; // kin
}

/** Does a vassal or bound polity obey this order? Rolls when the bond is weak. */
function loyaltyCheck(state: GameState, p: Player, t: TerritoryState): boolean {
  if (t.owner === p.id && (t.status === 'core' || t.status === 'conquered')) return true;
  if (p.lord === 'stark' && t.bond === 'honour') return true;
  const track = trackFor(p, t.bond);
  if (track >= 3) return true;
  const roll = d6(state);
  if (roll === 1 && track === 0 && t.owner === null) {
    breakFree(state, t, 'refused to obey');
    return false;
  }
  const ok = roll + track >= 6;
  if (!ok) log(state, `${tName(t.id)} refused ${nameOf(state, p.id)}'s order (rolled ${roll}).`);
  return ok;
}

function breakFree(state: GameState, t: TerritoryState, why: string) {
  const lordId = t.boundTo ?? t.owner;
  if (lordId) log(state, `${tName(t.id)} breaks free of ${nameOf(state, lordId)}: ${why}.`);
  Object.assign(t, { owner: null, status: null, bond: null, boundTo: null });
}

export function controls(t: TerritoryState, playerId: string) {
  return t.owner === playerId || (t.owner === null && t.boundTo === playerId);
}

/** Kill a lord or family member. A dead lord is succeeded by the eldest adult heir; with no family left the house is extinguished. */
export function killCharacter(state: GameState, playerId: string, who: 'lord' | string, how: string) {
  const p = player(state, playerId);
  if (p.out) return;
  if (who !== 'lord') {
    const card = p.family.find((f) => f.id === who);
    if (!card) return;
    p.family = p.family.filter((f) => f !== card);
    delete p.locations[who];
    log(state, `${card.name} of ${LORDS[p.lord].house} is ${how}.`);
    return;
  }
  log(state, `${p.lordName}, lord of ${LORDS[p.lord].house}, is ${how}.`);
  const heir = p.family.find((f) => f.childRounds === 0) ?? p.family[0];
  if (!heir) {
    p.out = true;
    for (const t of Object.values(state.territories)) {
      if (t.owner === playerId) Object.assign(t, { owner: null, status: null, bond: null, boundTo: null });
      if (t.boundTo === playerId) Object.assign(t, { boundTo: null, bond: null });
    }
    log(state, `House ${LORDS[p.lord].house} is extinguished. Its lands fall to their own lords.`);
    return;
  }
  p.family = p.family.filter((f) => f !== heir);
  p.lordName = heir.name;
  p.lordCaptive = false;
  if (p.locations[heir.id]) p.locations.lord = p.locations[heir.id];
  else delete p.locations.lord;
  delete p.locations[heir.id];
  if (!p.locations.lord) flee(state, p, 'lord');
  log(state, `${heir.name} is now lord of ${LORDS[p.lord].house}${heir.childRounds > 0 ? ', though still a child' : ''}.`);
}

// ---------------------------------------------------------------- round flow

function startRound(state: GameState) {
  state.round += 1;
  state.phase = 'council';
  state.orders = {};
  state.agreements = state.agreements.filter((g) => g.expires === null || g.expires >= state.round);
  log(state, `Round ${state.round} begins.`);
  if (state.robertAlive && state.round >= ROBERT_DIES_ROUND) {
    state.robertAlive = false;
    log(state, "King Robert is killed on a hunt. The Iron Throne is open: attacking King's Landing is no longer rebellion.");
  }
  harvest(state);
  for (const p of state.players) { p.ready = false; p.usedDiplomacy = false; }
}

export function levyIncome(state: GameState, playerId: string): number {
  const held = heldBy(state, playerId);
  let n = Math.max(3, Math.floor(held.length / 3));
  for (const [region, bonus] of Object.entries(REGION_BONUS)) {
    const inRegion = TERRITORIES.filter((t) => t.region === region);
    if (inRegion.every((t) => state.territories[t.id].owner === playerId)) n += bonus;
  }
  if (state.territories[KINGS_LANDING].owner === playerId) n += 3;
  const p = player(state, playerId);
  if (p.lord === 'renly') n += state.agreements.filter((g) => g.kind !== 'pact' && (g.a === playerId || g.b === playerId)).length;
  return n;
}

function harvest(state: GameState) {
  // neutral polities grow; ruined land recovers
  for (const t of Object.values(state.territories)) {
    if (t.owner === null) {
      const cap = t.id === KINGS_LANDING ? KL_CAP : NEUTRAL_CAP;
      if (t.levies < cap) t.levies += 1;
    }
    if (t.razeCooldown > 0) t.razeCooldown -= 1;
    else { if (t.ruinF > 0) t.ruinF -= 1; if (t.ruinP > 0) t.ruinP -= 1; }
  }
  if (state.round === 1) {
    for (const p of state.players) p.musterPool = levyIncome(state, p.id);
    return; // no income or upkeep before the first round's play
  }
  for (const p of state.players) {
    if (p.out) continue;
    const held = heldBy(state, p.id);
    let gold = 0, grain = 0;
    for (const t of held) {
      const def = TERRITORY[t.id];
      grain += Math.max(0, def.fertility - t.ruinF);
      gold += Math.max(0, def.population - t.ruinP) + (GOLD_MINES[t.id] ?? 0);
    }
    const tribute = payTribute(state, p, gold);
    gold -= tribute;
    const levies = held.reduce((n, t) => n + t.levies, 0);
    const conquered = held.filter((t) => t.status === 'conquered').length;
    const grainUpkeep = Math.ceil(levies / 4) + conquered;
    const goldUpkeep = conquered;
    p.gold += gold - goldUpkeep;
    p.grain += grain - grainUpkeep;
    let deserters = 0;
    if (p.gold < 0) { deserters += -p.gold; p.gold = 0; }
    if (p.grain < 0) { deserters += -p.grain; p.grain = 0; }
    if (deserters) removeLevies(state, p.id, deserters);
    for (const f of p.family) if (f.childRounds > 0) f.childRounds -= 1;
    log(state, `${nameOf(state, p.id)} collects ${gold} Gold and ${grain} Grain, pays ${goldUpkeep} Gold and ${grainUpkeep} Grain upkeep${deserters ? `; ${deserters} levies desert` : ''}.`);
    p.musterPool = levyIncome(state, p.id);
  }
  updateBetrothals(state);
}

function removeLevies(state: GameState, playerId: string, n: number) {
  const held = heldBy(state, playerId).sort((a, b) => b.levies - a.levies);
  while (n > 0 && held.some((t) => t.levies > 0)) {
    for (const t of held) { if (n > 0 && t.levies > 0) { t.levies -= 1; n -= 1; } }
  }
}

// ---------------------------------------------------------------- actions

export function applyAction(state: GameState, playerId: string, action: Action): void {
  applyInner(state, playerId, action);
  for (const p of state.players) {
    for (const who of Object.keys(p.locations)) {
      if (who !== 'lord' && !p.family.some((f) => f.id === who)) delete p.locations[who];
    }
  }
}

function applyInner(state: GameState, playerId: string, action: Action): void {
  if (state.phase === 'ended') throw new RuleError('The game is over');
  const p = player(state, playerId);
  if (p.out) throw new RuleError('Your house is out of the game');

  switch (action.type) {
    case 'ready': {
      if (state.phase === 'muster' && p.musterPool > 0) autoPlace(state, p);
      p.ready = true;
      if (state.players.filter((x) => !x.out).every((x) => x.ready)) advance(state);
      return;
    }
    case 'propose': {
      needPhase(state, 'council');
      if (action.to === playerId) throw new RuleError('You cannot make a pact with yourself');
      player(state, action.to);
      state.proposals.push({ id: newId(state, 'p'), kind: action.kind, from: playerId, to: action.to });
      log(state, `${nameOf(state, playerId)} proposes a${action.kind === 'alliance' ? 'n alliance' : ' pact'} to ${nameOf(state, action.to)}.`);
      return;
    }
    case 'answer': {
      needPhase(state, 'council');
      const pr = state.proposals.find((x) => x.id === action.proposalId && x.to === playerId);
      if (!pr) throw new RuleError('No such proposal');
      if (pr.kind === 'ransom') {
        if (action.accept) acceptRansom(state, pr);
        else log(state, `${nameOf(state, playerId)} refuses to pay the ransom.`);
        state.proposals = state.proposals.filter((x) => x !== pr);
        return;
      }
      if (pr.kind === 'fealty') {
        state.proposals = state.proposals.filter((x) => x !== pr);
        if (action.accept) acceptFealty(state, pr);
        else log(state, `${nameOf(state, playerId)} refuses fealty with ${nameOf(state, pr.from)}.`);
        return;
      }
      if (pr.kind === 'betrothal') {
        if (action.accept) acceptBetrothal(state, pr);
        state.proposals = state.proposals.filter((x) => x !== pr);
        if (!action.accept) log(state, `${nameOf(state, playerId)} refuses the betrothal offered by ${nameOf(state, pr.from)}.`);
        return;
      }
      state.proposals = state.proposals.filter((x) => x !== pr);
      if (action.accept) {
        state.agreements = state.agreements.filter((g) => !((g.a === pr.from && g.b === pr.to) || (g.a === pr.to && g.b === pr.from)));
        state.agreements.push({ id: newId(state, 'a'), kind: pr.kind as 'pact' | 'alliance', a: pr.from, b: pr.to, expires: pr.kind === 'pact' ? state.round + 2 : null });
      }
      log(state, `${nameOf(state, playerId)} ${action.accept ? 'accepts' : 'refuses'} the ${pr.kind} with ${nameOf(state, pr.from)}.`);
      return;
    }
    case 'proposeBetrothal':
      needPhase(state, 'council');
      proposeBetrothal(state, p, action.to, action.myCard, action.theirCard, action.iHost);
      return;
    case 'breakBetrothal':
      needPhase(state, 'council');
      breakBetrothal(state, p, action.betrothalId);
      return;
    case 'proposeFealty':
      needPhase(state, 'council');
      proposeFealty(state, p, action.to, action.iBend);
      return;
    case 'executeCaptive':
      needPhase(state, 'council');
      executeCaptive(state, p, action.captiveId);
      return;
    case 'releaseCaptive':
      needPhase(state, 'council');
      releaseCaptive(state, p, action.captiveId);
      return;
    case 'offerRansom':
      needPhase(state, 'council');
      offerRansom(state, p, action.captiveId, action.gold);
      return;
    case 'installCaptive':
      needPhase(state, 'council');
      if (p.usedDiplomacy) throw new RuleError('You have already used your diplomacy action this round');
      pay(p, 1);
      installCaptive(state, p, action.territory, action.captiveId);
      p.usedDiplomacy = true;
      return;
    case 'rebel':
      needPhase(state, 'council');
      rebel(state, p);
      return;
    case 'grantLand':
      needPhase(state, 'council');
      installVassalPlayer(state, p, action.territory, action.vassal);
      return;
    case 'setRedWedding':
      needPhase(state, 'council');
      setRedWedding(state, p, action.weddingId, action.on);
      return;
    case 'rsvp':
      needPhase(state, 'council');
      rsvp(state, p, action.weddingId, action.attend);
      return;
    case 'holdWedding':
    case 'marryPolity':
      needPhase(state, 'council');
      if (p.usedDiplomacy) throw new RuleError('You have already used your diplomacy action this round');
      if (action.type === 'holdWedding') holdWedding(state, p, action.betrothalId, !!action.redWedding);
      else marryPolity(state, p, action.territory, action.familyId);
      p.usedDiplomacy = true;
      return;
    case 'trade': {
      needPhase(state, 'council');
      const to = player(state, action.to);
      if (action.gold < 0 || action.grain < 0 || action.gold > p.gold || action.grain > p.grain) throw new RuleError('You do not have that much to give');
      p.gold -= action.gold; p.grain -= action.grain; to.gold += action.gold; to.grain += action.grain;
      log(state, `${nameOf(state, playerId)} gives ${action.gold} Gold and ${action.grain} Grain to ${nameOf(state, to.id)}.`);
      return;
    }
    case 'allyPolity':
    case 'demandSubmission':
    case 'vassalise':
    case 'installLord':
    case 'raze':
      needPhase(state, 'council');
      if (p.usedDiplomacy) throw new RuleError('You have already used your diplomacy action this round');
      diplomacy(state, p, action);
      p.usedDiplomacy = true;
      return;
    case 'place': {
      needPhase(state, 'muster');
      const t = state.territories[action.territory];
      if (!t || t.owner !== playerId) throw new RuleError('You can only muster in territories you hold');
      if (action.count < 1 || action.count > p.musterPool) throw new RuleError('Not enough levies to place');
      t.levies += action.count; p.musterPool -= action.count;
      return;
    }
    case 'buyLevies': {
      needPhase(state, 'muster');
      const cost = action.count * LEVY_COST;
      if (action.count < 1 || cost > p.gold) throw new RuleError('Not enough Gold');
      p.gold -= cost; p.musterPool += action.count;
      return;
    }
    case 'setOrders': {
      needPhase(state, 'orders');
      validateOrders(state, p, action.orders);
      state.orders[playerId] = action.orders;
      return;
    }
  }
}

function needPhase(state: GameState, phase: string) {
  if (state.phase !== phase) throw new RuleError(`That can only be done in the ${phase} phase`);
}

function autoPlace(state: GameState, p: Player) {
  const seat = state.territories[LORDS[p.lord].seat];
  const target = seat.owner === p.id ? seat : heldBy(state, p.id)[0];
  if (target) target.levies += p.musterPool;
  p.musterPool = 0;
}

function isLiege(p: Player, territory: string) {
  return LORDS[p.lord].liegeOf === TERRITORY[territory].region;
}

function diplomacy(state: GameState, p: Player, action: Extract<Action, { territory: string }>) {
  const t = state.territories[action.territory];
  if (!t) throw new RuleError('Unknown territory');
  const name = tName(t.id);
  switch (action.type) {
    case 'allyPolity': {
      if (t.owner !== null || t.boundTo !== null) throw new RuleError(`${name} is not a free polity`);
      if (t.id === KINGS_LANDING) throw new RuleError("King's Landing cannot be allied");
      if (p.honour < 3) throw new RuleError('You need Honour 3 or more');
      if (p.dread > p.honour) throw new RuleError('Your Dread is higher than your Honour: no polity will ally with you by offer');
      if (!adjacentToHeld(state, p.id, t.id)) throw new RuleError(`${name} must border your land`);
      const cost = isLiege(p, t.id) ? 1 : 2;
      pay(p, cost);
      Object.assign(t, { boundTo: p.id, bond: 'honour' });
      log(state, `${name} allies with ${nameOf(state, p.id)} (${cost} Gold).`);
      return;
    }
    case 'demandSubmission': {
      if (t.owner !== null || t.boundTo !== null) throw new RuleError(`${name} is not a free polity`);
      if (t.id === KINGS_LANDING) throw new RuleError("King's Landing will not submit");
      if (p.dread < 3) throw new RuleError('You need Dread 3 or more');
      const nearby = heldBy(state, p.id).filter((h) => canReach(state, p.id, h.id, t.id)).reduce((n, h) => n + h.levies, 0);
      if (nearby <= t.levies) throw new RuleError(`You need more levies next to ${name} than its ${t.levies}`);
      Object.assign(t, { boundTo: p.id, bond: 'dread' });
      log(state, `${name} submits to ${nameOf(state, p.id)} out of fear.`);
      return;
    }
    case 'vassalise': {
      if (t.owner !== null || t.boundTo !== p.id) throw new RuleError(`${name} must be allied or submitted to you first`);
      const cost = isLiege(p, t.id) ? 2 : 3;
      pay(p, cost);
      Object.assign(t, { owner: p.id, status: 'vassal', boundTo: null });
      log(state, `${name} becomes a vassal of ${nameOf(state, p.id)} (${cost} Gold).`);
      return;
    }
    case 'installLord': {
      if (t.owner !== p.id || t.status !== 'conquered') throw new RuleError(`You can only install a lord in land you conquered`);
      assertFree(state, p, action.familyId);
      const card = p.family.find((f) => f.id === action.familyId)!;
      if (card.childRounds > 0) throw new RuleError(`${card.name} is still a child`);
      pay(p, 1);
      p.family = p.family.filter((f) => f !== card);
      Object.assign(t, { status: 'vassal', bond: 'kin' });
      log(state, `${nameOf(state, p.id)} installs ${card.name} as lord of ${name}.`);
      return;
    }
    case 'raze': {
      if (t.owner !== p.id) throw new RuleError('You can only raze land you hold');
      const def = TERRITORY[t.id];
      p.gold += 3;
      Object.assign(t, { ruinF: def.fertility, ruinP: def.population, razeCooldown: 2 });
      log(state, `${nameOf(state, p.id)} razes ${name} for 3 Gold.`);
      gainDread(state, p.id, 1, `razing ${name}`);
      return;
    }
  }
}

function pay(p: Player, gold: number) {
  if (p.gold < gold) throw new RuleError(`That costs ${gold} Gold`);
  p.gold -= gold;
}

function validateOrders(state: GameState, p: Player, orders: Order[]) {
  const committed: Record<string, number> = {};
  const used = new Set<string>();
  const leaders = new Set<string>();
  for (const o of orders) {
    const from = state.territories[o.from];
    const banners = !!from && callsBanners(state, p, from);
    if (!from || (!controls(from, p.id) && !banners)) throw new RuleError(`You do not command ${o.from}`);
    if (banners && o.kind !== 'march') throw new RuleError(`You can only march your vassal's levies`);
    if (o.kind !== 'march' && used.has(o.from)) throw new RuleError(`${tName(o.from)} already has an order`);
    used.add(o.from);
    if (o.kind === 'hold') continue;
    if (!state.territories[o.to]) throw new RuleError('Unknown target');
    if (o.to === o.from) throw new RuleError('Choose a different target');
    if (!canReach(state, p.id, o.from, o.to)) throw new RuleError(`${tName(o.from)} cannot reach ${tName(o.to)}`);
    if (p.lord === 'martell' && state.round <= 2 && TERRITORY[o.to].region !== 'dorne') throw new RuleError('Doran cannot march outside Dorne in rounds 1 and 2');
    if (o.kind === 'raid' && from.levies < 1) throw new RuleError('Raiding needs at least 1 levy');
    if (o.kind === 'march') {
      if (!Number.isInteger(o.count) || o.count < 1) throw new RuleError('March at least 1 levy');
      if (o.commander) {
        if (banners) throw new RuleError("Your vassal's levies march under their own banners");
        if (leaders.has(o.commander)) throw new RuleError('A commander can only lead one army');
        leaders.add(o.commander);
        assertCanLead(p, o.commander, o.from);
      }
      committed[o.from] = (committed[o.from] ?? 0) + o.count;
      if (banners && committed[o.from] > bannerShare(from.levies)) throw new RuleError(`You can call at most half of ${tName(o.from)}'s levies`);
      if (committed[o.from] > from.levies) throw new RuleError(`${tName(o.from)} only has ${from.levies} levies`);
    }
  }
}

// ---------------------------------------------------------------- resolution

function advance(state: GameState) {
  for (const p of state.players) p.ready = false;
  if (state.phase === 'council') {
    resolveWeddings(state);
    state.yieldOffers = [];
    markLandless(state);
    state.phase = 'muster'; state.proposals = []; return;
  }
  if (state.phase === 'muster') { state.phase = 'orders'; return; }
  if (state.phase === 'orders') {
    resolveOrders(state);
    checkVictory(state);
    if ((state.phase as string) !== 'ended') startRound(state);
  }
}

interface Army { owner: string; from: string; to: string; count: number; commander?: string }

export interface BattleResult { attackerLeft: number; defenderLeft: number; attackerWon: boolean }

/** Risk dice until the defender is wiped out or the attacker has lost half its army. */
export function fight(state: GameState, attackers: number, defenders: number, opts: { defBonus?: number; attBonus?: number; attackerDiceMalus?: number } = {}): BattleResult {
  const start = attackers;
  const retreatAt = start - Math.ceil(start / 2);
  let a = attackers, d = defenders;
  while (d > 0 && a > retreatAt && a > 0) {
    const ad = Math.max(1, Math.min(3, a) - (opts.attackerDiceMalus ?? 0));
    const dd = Math.min(2, d);
    const ar = Array.from({ length: ad }, () => d6(state)).sort((x, y) => y - x);
    const dr = Array.from({ length: dd }, () => d6(state)).sort((x, y) => y - x);
    dr[0] += opts.defBonus ?? 0;
    ar[0] += opts.attBonus ?? 0;
    for (let i = 0; i < Math.min(ad, dd); i++) {
      if (ar[i] > dr[i]) d -= 1; else a -= 1;
    }
  }
  return { attackerLeft: a, defenderLeft: d, attackerWon: d === 0 };
}

function revealOrders(state: GameState) {
  for (const p of state.players) {
    const orders = state.orders[p.id] ?? [];
    for (const o of orders) {
      if (o.kind === 'march') {
        const lead = o.commander ? (o.commander === 'lord' ? p.lordName : p.family.find((f) => f.id === o.commander)?.name) : null;
        log(state, `${nameOf(state, p.id)}: ${o.count} from ${tName(o.from)} march on ${tName(o.to)}${lead ? `, led by ${lead}` : ''}.`);
      }
      if (o.kind === 'raid') log(state, `${nameOf(state, p.id)}: ${tName(o.from)} raids ${tName(o.to)}.`);
    }
  }
}

function resolveOrders(state: GameState) {
  revealOrders(state);
  const losers = new Set<string>();
  const holding = new Set<string>();
  const armies: Army[] = [];
  const raids: { owner: string; from: string; to: string }[] = [];

  const startLevies = Object.fromEntries(Object.values(state.territories).map((t) => [t.id, t.levies]));
  const called: Record<string, number> = {};
  // Lieges call their banners first, so vassals march with what is left.
  const byLiegeFirst = [...state.players].sort((a, b) => Number(!!a.liege) - Number(!!b.liege));
  for (const p of byLiegeFirst) {
    for (const o of state.orders[p.id] ?? []) {
      const from = state.territories[o.from];
      if (o.kind === 'march' && callsBanners(state, p, from)) {
        const room = bannerShare(startLevies[o.from]) - (called[o.from] ?? 0);
        const count = Math.min(o.count, room, from.levies);
        if (count < 1) continue;
        called[o.from] = (called[o.from] ?? 0) + count;
        from.levies -= count;
        armies.push({ owner: p.id, from: o.from, to: o.to, count });
        continue;
      }
      if (!controls(from, p.id)) continue;
      if (o.kind === 'hold') { holding.add(o.from); continue; }
      if (!loyaltyCheck(state, p, from)) continue;
      if (o.kind === 'raid') raids.push({ owner: p.id, from: o.from, to: o.to });
      else {
        const count = Math.min(o.count, from.levies);
        if (count < 1) continue;
        from.levies -= count;
        const commander = o.commander && p.locations[o.commander] === o.from ? o.commander : undefined;
        if (commander) delete p.locations[commander];
        armies.push({ owner: p.id, from: o.from, to: o.to, count, commander });
      }
    }
  }

  // Raids: one round of dice. Win it and carry off the harvest.
  for (const r of raids) {
    const from = state.territories[r.from];
    const to = state.territories[r.to];
    if (!controls(from, r.owner) || from.levies < 1) continue;
    if (to.owner === r.owner) continue;
    checkBetrayal(state, r.owner, to);
    const ad = Math.min(3, from.levies), dd = Math.min(2, Math.max(1, to.levies));
    const ar = Array.from({ length: ad }, () => d6(state)).sort((x, y) => y - x);
    const dr = to.levies > 0 ? Array.from({ length: dd }, () => d6(state)).sort((x, y) => y - x) : [];
    let aLoss = 0, dLoss = 0;
    for (let i = 0; i < Math.min(ad, dr.length); i++) { if (ar[i] > dr[i]) dLoss++; else aLoss++; }
    from.levies -= aLoss; to.levies -= dLoss;
    if (dLoss >= aLoss) {
      const def = TERRITORY[to.id];
      const mult = player(state, r.owner).lord === 'greyjoy' ? 2 : 1;
      const grain = Math.max(0, def.fertility - to.ruinF) * mult;
      const gold = Math.max(0, def.population - to.ruinP) * mult;
      const p = player(state, r.owner);
      p.grain += grain; p.gold += gold;
      to.ruinF = Math.min(def.fertility, to.ruinF + 1);
      log(state, `The raid on ${tName(to.id)} succeeds: ${gold} Gold and ${grain} Grain taken, fields burned.`);
    } else {
      log(state, `The raid on ${tName(to.id)} is driven off.`);
      losers.add(r.owner);
    }
    if (to.owner && dLoss > aLoss) losers.add(to.owner);
  }

  // Head-on clashes: armies marching into each other meet in the middle.
  for (const x of armies) {
    for (const y of armies) {
      if (x === y || x.count === 0 || y.count === 0) continue;
      if (x.from === y.to && x.to === y.from && x.owner !== y.owner) {
        const [big, small] = x.count >= y.count ? [x, y] : [y, x];
        const r = fight(state, big.count, small.count);
        big.count = r.attackerLeft; small.count = r.defenderLeft;
        log(state, `Armies of ${nameOf(state, big.owner)} and ${nameOf(state, small.owner)} clash between ${tName(x.from)} and ${tName(y.from)}.`);
        const loser = r.attackerWon ? small : big;
        const winner = loser === big ? small : big;
        losers.add(loser.owner);
        // the loser falls back home
        state.territories[loser.from].levies += loser.count;
        if (loser.commander) {
          const lp = player(state, loser.owner);
          if (loser.count > 0) lp.locations[loser.commander] = loser.from;
          else fate(state, lp, loser.commander, loser.from, winner.owner);
          loser.commander = undefined;
        }
        loser.count = 0;
      }
    }
  }

  // Tolls and other march perks.
  for (const a of armies) {
    if (a.count === 0) continue;
    for (const p of state.players) {
      if (p.id === a.owner || p.out) continue;
      if (p.lord === 'frey' && (a.to === 'the_twins' || a.from === 'the_twins') && state.territories.the_twins.owner === p.id) {
        const payer = player(state, a.owner);
        if (payer.gold > 0) { payer.gold -= 1; p.gold += 1; log(state, `${nameOf(state, a.owner)} pays Walder Frey's toll.`); }
      }
      if (p.lord === 'tully' && TERRITORY[a.to].region === 'riverlands' && TERRITORY[a.from].region !== 'riverlands' && state.territories.riverrun.owner === p.id) {
        p.gold += 1;
      }
    }
  }

  // Marches: resolve each target, biggest army first.
  const targets = [...new Set(armies.filter((a) => a.count > 0).map((a) => a.to))];
  for (const target of targets) {
    const t = state.territories[target];
    const incoming = armies.filter((a) => a.to === target && a.count > 0).sort((a, b) => b.count - a.count);
    for (const a of incoming) {
      const ap = player(state, a.owner);
      if (controls(t, a.owner) || sameRealm(state, a.owner, t)) {
        t.levies += a.count;
        if (a.commander) { ap.locations[a.commander] = target; a.commander = undefined; }
        continue;
      }
      checkBetrayal(state, a.owner, t);
      checkRebellion(state, a.owner, t);
      const defender = t.owner ?? t.boundTo;
      let won = t.levies === 0;
      let left = a.count;
      if (!won) {
        const dp = t.owner ? player(state, t.owner) : null;
        const defLed = commandBonus(dp, !!dp && charactersAt(dp, t.id).length > 0);
        const defBonus = Math.min(2, (DEFENCE_BONUS[t.id] ?? 0) + (holding.has(t.id) ? 1 : 0)) + defLed;
        const dorne = TERRITORY[t.id].region === 'dorne' && state.players.some((p) => p.lord === 'martell' && p.id === t.owner && state.territories.sunspear.owner === p.id);
        const r = fight(state, a.count, t.levies, { defBonus, attBonus: commandBonus(ap, !!a.commander), attackerDiceMalus: dorne ? 1 : 0 });
        t.levies = r.defenderLeft; left = r.attackerLeft; won = r.attackerWon;
        log(state, `Battle at ${tName(t.id)}: ${nameOf(state, a.owner)} ${won ? 'wins' : 'is thrown back'} (${a.count} → ${left} vs ${r.defenderLeft} left).`);
      } else {
        log(state, `${nameOf(state, a.owner)} takes undefended ${tName(t.id)}.`);
      }
      if (won) {
        if (defender) losers.add(defender);
        const fallenLord = t.owner ? player(state, t.owner) : null;
        if (fallenLord && seatOf(fallenLord) === t.id && !fallenLord.liege) {
          state.yieldOffers = state.yieldOffers.filter((y) => y.player !== fallenLord.id);
          state.yieldOffers.push({ player: fallenLord.id, to: a.owner, seat: t.id, round: state.round + 1 });
          log(state, `${nameOf(state, fallenLord.id)} may bend the knee to ${nameOf(state, a.owner)} next council to win ${tName(t.id)} back.`);
        }
        const caught = fallenLord ? charactersAt(fallenLord, t.id) : [];
        Object.assign(t, { owner: a.owner, status: 'conquered', bond: null, boundTo: null, levies: left });
        holding.delete(t.id);
        if (a.commander) { ap.locations[a.commander] = target; a.commander = undefined; }
        for (const who of caught) fate(state, fallenLord!, who, t.id, a.owner);
      } else {
        losers.add(a.owner);
        const home = state.territories[a.from];
        const safeHome = controls(home, a.owner) || sameRealm(state, a.owner, home);
        if (safeHome) home.levies += left;
        if (a.commander) {
          if (left > 0 && safeHome) ap.locations[a.commander] = a.from;
          else if (left > 0) flee(state, ap, a.commander);
          else fate(state, ap, a.commander, t.id, t.owner);
          a.commander = undefined;
        }
      }
    }
  }

  // Dread is brittle: every defeat shakes polities held by fear.
  for (const loser of losers) {
    for (const t of Object.values(state.territories)) {
      const boundToLoser = (t.owner === loser && t.status === 'vassal' && t.bond === 'dread') || (t.owner === null && t.boundTo === loser && t.bond === 'dread');
      if (boundToLoser && d6(state) === 1) breakFree(state, t, 'their lord looks weak after a defeat');
    }
  }

  // Any commander whose army never reached battle goes home.
  for (const a of armies) {
    if (!a.commander) continue;
    const ap = player(state, a.owner);
    if (controls(state.territories[a.from], a.owner)) ap.locations[a.commander] = a.from;
    else flee(state, ap, a.commander);
  }
  markLandless(state);
  freeOrphanedCaptives(state);
}

/** Houses with no land left are out (landless play comes later), unless they may still bend the knee for their seat. */
function markLandless(state: GameState) {
  for (const p of state.players) {
    if (p.out || heldBy(state, p.id).length > 0) continue;
    if (state.yieldOffers.some((y) => y.player === p.id)) continue;
    p.out = true;
    if (p.liege) p.liege = null;
    for (const v of state.players) if (v.liege === p.id) { v.liege = null; log(state, `${nameOf(state, v.id)} is freed from fealty.`); }
    log(state, `${nameOf(state, p.id)} has lost every territory and is out of the game.`);
  }
}

function callsBanners(state: GameState, p: Player, t: TerritoryState) {
  return !!t.owner && t.owner !== p.id && player(state, t.owner).liege === p.id && t.status !== null;
}

function checkBetrayal(state: GameState, attacker: string, t: TerritoryState) {
  const victim = t.owner ?? t.boundTo;
  if (!victim || victim === attacker) return;
  const att = player(state, attacker), vic = player(state, victim);
  if (att.liege === victim) rebel(state, att, 'turns their swords');
  else if (vic.liege === attacker) releaseByBetrayal(state, att, vic);
  const between = (a: string, b: string) => (a === attacker && b === victim) || (a === victim && b === attacker);
  const v = player(state, victim);
  // Anyone may break faith with a feared or Accursed lord.
  const fairGame = v.dread > v.honour || v.marks.includes('accursed');
  const g = state.agreements.find((x) => between(x.a, x.b));
  if (g) {
    state.agreements = state.agreements.filter((x) => x !== g);
    if (fairGame) log(state, `${nameOf(state, attacker)} breaks the ${g.kind} with ${nameOf(state, victim)}, who is too ${v.marks.includes('accursed') ? 'cursed' : 'feared'} to be pitied.`);
    else changeHonour(state, attacker, g.kind === 'marriage' ? -3 : -2, `breaking the ${g.kind} with ${nameOf(state, victim)}`);
  }
  const promised = state.betrothals.filter((b) => between(b.host, b.guest));
  if (promised.length) {
    state.betrothals = state.betrothals.filter((b) => !promised.includes(b));
    if (fairGame) log(state, `The betrothal between ${nameOf(state, attacker)} and ${nameOf(state, victim)} ends in war.`);
    else changeHonour(state, attacker, -1, `attacking a betrothed house`);
  }
}

function checkRebellion(state: GameState, attacker: string, t: TerritoryState) {
  if (t.id !== KINGS_LANDING || !state.robertAlive || t.owner !== null) return;
  const p = player(state, attacker);
  if (LORDS[p.lord].claimant) return;
  changeHonour(state, attacker, -2, 'rebelling against King Robert');
  gainDread(state, attacker, 1, 'rebelling against King Robert');
}

function checkVictory(state: GameState) {
  const kl = state.territories[KINGS_LANDING].owner;
  const holdsKL = (p: Player) => kl === p.id || (!!kl && player(state, kl).liege === p.id);
  const qualified = state.players.filter((p) => !p.out && !p.liege && holdsKL(p) && realmSize(state, p.id) >= state.victoryTarget);
  if (qualified.length === 0) return;
  const best = Math.max(...qualified.map((p) => realmSize(state, p.id)));
  state.winners = qualified.filter((p) => realmSize(state, p.id) === best).map((p) => p.id);
  state.phase = 'ended';
  log(state, `${state.winners.map((id) => nameOf(state, id)).join(' and ')} sits the Iron Throne with ${best} territories. The game is won.`);
}

// ---------------------------------------------------------------- views

/** What one player may see: everything except other players' secret orders. */
export function viewFor(state: GameState, playerId: string | null) {
  const { seed: _seed, orders, weddings, ...rest } = state;
  return {
    ...rest,
    weddings: weddings.map((w) => (w.host === playerId ? w : { ...w, redWedding: false })),
    myOrders: playerId ? orders[playerId] ?? [] : [],
    ordersGiven: Object.fromEntries(state.players.map((p) => [p.id, (orders[p.id]?.length ?? 0) > 0])),
    levyIncome: Object.fromEntries(state.players.map((p) => [p.id, levyIncome(state, p.id)])),
    realm: Object.fromEntries(state.players.map((p) => [p.id, realmSize(state, p.id)])),
  };
}
export type GameView = ReturnType<typeof viewFor>;
