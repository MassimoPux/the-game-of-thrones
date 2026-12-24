import { describe, expect, it } from 'vitest';
import { applyAction, createGame, RuleError, viewFor } from './engine';
import type { GameState } from './types';

const pl = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;
const readyAll = (s: GameState) => s.players.filter((p) => !p.out).forEach((p) => applyAction(s, p.id, { type: 'ready' }));
const toOrders = (s: GameState) => { readyAll(s); readyAll(s); };

// Tully (liege) and Frey (vassal) are neighbours; Stark looks on.
function sworn() {
  const s = createGame('g', [
    { id: 't', name: 'Tom', lord: 'tully' },
    { id: 'f', name: 'Fay', lord: 'frey' },
    { id: 's', name: 'Sam', lord: 'stark' },
  ], { seed: 11 });
  applyAction(s, 'f', { type: 'proposeFealty', to: 't', iBend: true });
  applyAction(s, 't', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
  return s;
}

describe('fealty', () => {
  it('swears a player to a liege and counts their land for the liege', () => {
    const s = sworn();
    expect(pl(s, 'f').liege).toBe('t');
    expect(viewFor(s, 't').realm.t).toBe(4); // 3 Tully + the Twins
  });
  it('works when demanded too, and forbids chains of vassals', () => {
    const s = createGame('g', [{ id: 'a', name: 'A', lord: 'stark' }, { id: 'b', name: 'B', lord: 'bolton' }, { id: 'c', name: 'C', lord: 'tully' }], { seed: 2 });
    applyAction(s, 'a', { type: 'proposeFealty', to: 'b', iBend: false });
    applyAction(s, 'b', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    expect(pl(s, 'b').liege).toBe('a');
    expect(() => applyAction(s, 'b', { type: 'proposeFealty', to: 'c', iBend: false })).toThrow(RuleError);
  });
  it('pays half the vassal\'s Gold income as tribute', () => {
    const s = sworn();
    readyAll(s); readyAll(s); readyAll(s); // to round 2 harvest
    // the Twins: population 2 → tribute 1
    expect(s.log.some((l) => l.text.includes('pays 1 Gold tribute'))).toBe(true);
    expect(pl(s, 'f').gold).toBe(6);
  });
});

describe('the call to banners', () => {
  it('lets the liege march half of a vassal territory\'s levies, and no more', () => {
    const s = sworn();
    toOrders(s);
    const twins = s.territories.the_twins.levies; // 6 + muster
    expect(() => applyAction(s, 't', { type: 'setOrders', orders: [{ kind: 'march', from: 'the_twins', to: 'the_neck', count: Math.floor(twins / 2) + 1 }] })).toThrow(/half/);
    applyAction(s, 't', { type: 'setOrders', orders: [{ kind: 'march', from: 'the_twins', to: 'the_neck', count: Math.floor(twins / 2) }] });
    readyAll(s);
    expect(s.log.some((l) => l.text.includes('Tom (Tully): ' + Math.floor(twins / 2) + ' from The Twins march on The Neck'))).toBe(true);
    expect(s.log.some((l) => l.text.includes('Battle at The Neck: Tom (Tully)'))).toBe(true);
  });
  it('lets the liege grant conquered land to a vassal', () => {
    const s = sworn();
    Object.assign(s.territories.harrenhal, { owner: 't', status: 'conquered' });
    applyAction(s, 't', { type: 'grantLand', territory: 'harrenhal', vassal: 'f' });
    expect(s.territories.harrenhal.owner).toBe('f');
    expect(() => applyAction(s, 't', { type: 'grantLand', territory: 'seagard', vassal: 's' })).toThrow(RuleError);
  });
});

describe('rebellion', () => {
  it('costs Honour unless the liege has less of it', () => {
    const s = sworn();
    applyAction(s, 'f', { type: 'rebel' });
    expect(pl(s, 'f').liege).toBeNull();
    expect(pl(s, 'f').honour).toBe(0); // already 0
    const s2 = createGame('g', [{ id: 'l', name: 'L', lord: 'lannister' }, { id: 'n', name: 'N', lord: 'stark' }], { seed: 4 });
    applyAction(s2, 'n', { type: 'proposeFealty', to: 'l', iBend: true });
    applyAction(s2, 'l', { type: 'answer', proposalId: s2.proposals[0].id, accept: true });
    applyAction(s2, 'n', { type: 'rebel' });
    expect(pl(s2, 'n').honour).toBe(5); // Tywin's Honour 1 < Ned's 5: no shame
  });
  it('marching into a vassal\'s land reinforces it rather than attacking', () => {
    const s = sworn();
    toOrders(s);
    const before = s.territories.the_twins.levies;
    applyAction(s, 't', { type: 'setOrders', orders: [{ kind: 'march', from: 'riverrun', to: 'the_twins', count: 2 }] });
    readyAll(s);
    expect(s.territories.the_twins.owner).toBe('f');
    expect(s.territories.the_twins.levies).toBe(before + 2);
    expect(pl(s, 'f').liege).toBe('t');
  });
});

describe('bending the knee after your seat falls', () => {
  it('returns the seat to its lord as a vassal of the conqueror', () => {
    const s = createGame('g', [{ id: 't', name: 'Tom', lord: 'tully' }, { id: 'f', name: 'Fay', lord: 'frey' }], { seed: 9 });
    toOrders(s);
    s.territories.the_twins.levies = 0;
    applyAction(s, 't', { type: 'setOrders', orders: [{ kind: 'march', from: 'riverrun', to: 'the_twins', count: 3 }] });
    readyAll(s);
    expect(s.territories.the_twins.owner).toBe('t');
    expect(pl(s, 'f').out).toBe(false); // may still bend the knee
    applyAction(s, 'f', { type: 'proposeFealty', to: 't', iBend: true });
    applyAction(s, 't', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    expect(s.territories.the_twins.owner).toBe('f');
    expect(pl(s, 'f').liege).toBe('t');
  });
  it('a lord who will not bend the knee is out once the council ends', () => {
    const s = createGame('g', [{ id: 't', name: 'Tom', lord: 'tully' }, { id: 'f', name: 'Fay', lord: 'frey' }], { seed: 9 });
    toOrders(s);
    s.territories.the_twins.levies = 0;
    applyAction(s, 't', { type: 'setOrders', orders: [{ kind: 'march', from: 'riverrun', to: 'the_twins', count: 3 }] });
    readyAll(s);
    readyAll(s);
    expect(pl(s, 'f').out).toBe(true);
  });
});
