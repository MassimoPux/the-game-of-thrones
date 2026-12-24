import { describe, expect, it } from 'vitest';
import { applyAction, canReach, createGame, fight, heldBy, levyIncome, RuleError } from './engine';
import { TERRITORIES } from './data';
import type { GameState } from './types';

const twoPlayers = () => createGame('g', [
  { id: 'a', name: 'Ann', lord: 'stark' },
  { id: 'b', name: 'Ben', lord: 'lannister' },
], { seed: 42 });

const readyAll = (s: GameState) => s.players.forEach((p) => applyAction(s, p.id, { type: 'ready' }));

describe('setup', () => {
  it('has 50 territories with symmetric borders', () => {
    expect(TERRITORIES).toHaveLength(50);
    for (const t of TERRITORIES) for (const b of t.borders) {
      expect(TERRITORIES.find((x) => x.id === b)!.borders).toContain(t.id);
    }
  });
  it('gives each lord a seat and two vassals', () => {
    const s = twoPlayers();
    expect(heldBy(s, 'a').map((t) => t.id).sort()).toEqual(['last_hearth', 'white_harbor', 'winterfell']);
    expect(s.territories.winterfell.levies).toBe(4);
    expect(s.round).toBe(1);
    expect(s.phase).toBe('council');
    expect(s.players[0].musterPool).toBe(3);
  });
});

describe('council', () => {
  it('lets Ned ally a bordering polity at the liege discount, once per round', () => {
    const s = twoPlayers();
    applyAction(s, 'a', { type: 'allyPolity', territory: 'karhold' }) ;
    expect(s.territories.karhold.boundTo).toBe('a');
    expect(s.players[0].gold).toBe(4);
    expect(() => applyAction(s, 'a', { type: 'allyPolity', territory: 'barrowton' })).toThrow(RuleError);
  });
  it('stops Tywin allying by offer because his Dread is above his Honour', () => {
    const s = twoPlayers();
    expect(() => applyAction(s, 'b', { type: 'allyPolity', territory: 'banefort' })).toThrow(/Honour/);
  });
  it('lets Tywin frighten a neighbour into submission', () => {
    const s = twoPlayers();
    applyAction(s, 'b', { type: 'demandSubmission', territory: 'banefort' });
    expect(s.territories.banefort.bond).toBe('dread');
  });
});

describe('battles', () => {
  it('attacker retreats after losing half, or wins', () => {
    const s = twoPlayers();
    for (let i = 0; i < 50; i++) {
      const r = fight(s, 6, 3);
      expect(r.attackerWon ? r.defenderLeft === 0 : r.attackerLeft <= 3).toBe(true);
    }
  });
  it('runs a full round with secret orders and conquest', () => {
    const s = twoPlayers();
    readyAll(s); // council → muster
    expect(s.phase).toBe('muster');
    readyAll(s); // auto-place → orders
    expect(s.phase).toBe('orders');
    expect(s.territories.winterfell.levies).toBe(7);
    applyAction(s, 'a', { type: 'setOrders', orders: [{ kind: 'march', from: 'winterfell', to: 'barrowton', count: 6 }] });
    readyAll(s);
    expect(s.round).toBe(2);
    expect(s.phase).toBe('council');
    expect(s.log.some((l) => l.text.includes('Barrowton'))).toBe(true);
  });
  it('rejects orders for armies you do not command', () => {
    const s = twoPlayers();
    readyAll(s); readyAll(s);
    expect(() => applyAction(s, 'a', { type: 'setOrders', orders: [{ kind: 'march', from: 'casterly_rock', to: 'banefort', count: 1 }] })).toThrow(RuleError);
  });
});

describe('fleets and income', () => {
  it('only fleet houses cross the sea', () => {
    const s = createGame('g', [{ id: 'g', name: 'Gil', lord: 'greyjoy' }, { id: 'l', name: 'Lia', lord: 'lannister' }], { seed: 1 });
    expect(canReach(s, 'g', 'pyke', 'seagard')).toBe(true);
    expect(canReach(s, 'l', 'casterly_rock', 'the_arbor')).toBe(false);
  });
  it('pays Lannister gold mines from round 2', () => {
    const s = twoPlayers();
    readyAll(s); readyAll(s); readyAll(s);
    // Casterly Rock 3+3 mine, Crakehall 1, Golden Tooth 2+1 mine = 10
    expect(s.players[1].gold).toBe(15);
    expect(levyIncome(s, 'b')).toBe(3);
  });
});
