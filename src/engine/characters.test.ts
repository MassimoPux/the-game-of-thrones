import { describe, expect, it } from 'vitest';
import { applyAction, createGame, fight, RuleError } from './engine';
import type { GameState } from './types';

const pl = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;
const readyAll = (s: GameState) => s.players.filter((p) => !p.out).forEach((p) => applyAction(s, p.id, { type: 'ready' }));
const toOrders = (s: GameState) => { readyAll(s); readyAll(s); };
const card = (s: GameState, pid: string, name: string) => pl(s, pid).family.find((f) => f.name === name)!.id;

describe('characters on the map', () => {
  it('starts everyone at their seat, and Theon as Ned\'s hostage', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'g', name: 'G', lord: 'greyjoy' }], { seed: 1 });
    expect(pl(s, 'n').locations.lord).toBe('winterfell');
    expect(s.captives).toHaveLength(1);
    expect(s.captives[0]).toMatchObject({ name: 'Theon', heldBy: 'n', house: 'g', hostage: true });
    expect(pl(s, 'g').family.some((f) => f.name === 'Theon')).toBe(false);
  });
  it('keeps Theon at home without Stark', () => {
    const s = createGame('g', [{ id: 'l', name: 'L', lord: 'lannister' }, { id: 'g', name: 'G', lord: 'greyjoy' }], { seed: 1 });
    expect(pl(s, 'g').family[0].name).toBe('Theon');
    expect(s.captives).toHaveLength(0);
  });
});

describe('commanders', () => {
  it('must be adults standing where the army marches from', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'l', name: 'L', lord: 'lannister' }], { seed: 1 });
    toOrders(s);
    expect(() => applyAction(s, 'n', { type: 'setOrders', orders: [{ kind: 'march', from: 'winterfell', to: 'barrowton', count: 2, commander: card(s, 'n', 'Bran') }] })).toThrow(/too young/);
    expect(() => applyAction(s, 'n', { type: 'setOrders', orders: [{ kind: 'march', from: 'white_harbor', to: 'barrowton', count: 1, commander: 'lord' }] })).toThrow(RuleError);
    applyAction(s, 'n', { type: 'setOrders', orders: [{ kind: 'march', from: 'winterfell', to: 'barrowton', count: 6, commander: 'lord' }] });
  });
  it('move with a victorious army', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'l', name: 'L', lord: 'lannister' }], { seed: 1 });
    toOrders(s);
    s.territories.barrowton.levies = 0;
    applyAction(s, 'n', { type: 'setOrders', orders: [{ kind: 'march', from: 'winterfell', to: 'barrowton', count: 3, commander: 'lord' }] });
    readyAll(s);
    expect(pl(s, 'n').locations.lord).toBe('barrowton');
  });
  it('a commander adds 1 to the highest die', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'l', name: 'L', lord: 'lannister' }], { seed: 1 });
    let led = 0, unled = 0;
    for (let i = 0; i < 400; i++) {
      if (fight(s, 3, 3, { attBonus: 1 }).attackerWon) led++;
      if (fight(s, 3, 3).attackerWon) unled++;
    }
    expect(led).toBeGreaterThan(unled);
  });
});

describe('capture and captives', () => {
  // Lannister takes Winterfell with Ned inside, repeatedly, until each fate has been seen.
  function storm(seed: number) {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'l', name: 'L', lord: 'lannister' }], { seed });
    toOrders(s);
    s.territories.winterfell.levies = 0;
    s.territories.barrowton = { ...s.territories.barrowton, owner: 'l', status: 'conquered', levies: 9 };
    applyAction(s, 'l', { type: 'setOrders', orders: [{ kind: 'march', from: 'barrowton', to: 'winterfell', count: 8 }] });
    readyAll(s);
    return s;
  }
  it('lords caught when their seat falls die, are captured, or escape', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const s = storm(seed);
      const ned = s.captives.find((c) => c.isLord);
      if (ned) outcomes.add('captured');
      else if (pl(s, 'n').lordName !== 'Eddard Stark') outcomes.add('killed');
      else outcomes.add('escaped');
    }
    expect(outcomes).toEqual(new Set(['captured', 'killed', 'escaped']));
  });
  it('a killed lord is succeeded; ransoming and releasing bring captives home', () => {
    let s: GameState | null = null;
    for (let seed = 1; seed < 60 && !s; seed++) { const x = storm(seed); if (x.captives.some((c) => c.isLord)) s = x; }
    const ned = s!.captives.find((c) => c.isLord)!;
    expect(pl(s!, 'n').lordCaptive).toBe(true);
    applyAction(s!, 'l', { type: 'offerRansom', captiveId: ned.id, gold: 3 });
    const pr = s!.proposals.find((p) => p.kind === 'ransom')!;
    const goldBefore = pl(s!, 'l').gold;
    applyAction(s!, 'n', { type: 'answer', proposalId: pr.id, accept: true });
    expect(pl(s!, 'n').lordCaptive).toBe(false);
    expect(pl(s!, 'l').gold).toBe(goldBefore + 3);
    expect(pl(s!, 'n').locations.lord).toBeDefined();
  });
  it('executing a captive lord passes the house to the heir', () => {
    let s: GameState | null = null;
    for (let seed = 1; seed < 60 && !s; seed++) { const x = storm(seed); if (x.captives.some((c) => c.isLord)) s = x; }
    const ned = s!.captives.find((c) => c.isLord)!;
    const dread = pl(s!, 'l').dread;
    applyAction(s!, 'l', { type: 'executeCaptive', captiveId: ned.id });
    expect(pl(s!, 'n').lordName).not.toBe('Eddard Stark');
    expect(pl(s!, 'n').out).toBe(false);
    expect(pl(s!, 'l').dread).toBe(Math.min(5, dread + 2)); // Ruthless: +1 extra
  });
  it('killing a hostage is worse than executing a prisoner', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'g', name: 'G', lord: 'greyjoy' }], { seed: 1 });
    applyAction(s, 'n', { type: 'executeCaptive', captiveId: s.captives[0].id });
    expect(pl(s, 'n').honour).toBe(1); // -2 doubled for Oathbound
  });
  it('a captive can be installed as lord of conquered land, bound by fear', () => {
    const s = createGame('g', [{ id: 'n', name: 'N', lord: 'stark' }, { id: 'g', name: 'G', lord: 'greyjoy' }], { seed: 1 });
    Object.assign(s.territories.karhold, { owner: 'n', status: 'conquered' });
    applyAction(s, 'n', { type: 'installCaptive', territory: 'karhold', captiveId: s.captives[0].id });
    expect(s.territories.karhold).toMatchObject({ status: 'vassal', bond: 'dread' });
  });
});
