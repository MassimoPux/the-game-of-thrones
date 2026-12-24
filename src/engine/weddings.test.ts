import { describe, expect, it } from 'vitest';
import { applyAction, createGame, RuleError } from './engine';
import type { GameState } from './types';

// Frey (Ruthless, lots of adult children) and Tully (Edmure is adult), plus Stark as an ally of Tully.
const setup = () => {
  const s = createGame('g', [
    { id: 'f', name: 'Fay', lord: 'frey' },
    { id: 't', name: 'Tom', lord: 'tully' },
    { id: 's', name: 'Sam', lord: 'stark' },
  ], { seed: 7 });
  return s;
};
const card = (s: GameState, pid: string, name: string) => s.players.find((p) => p.id === pid)!.family.find((f) => f.name === name)!.id;
const pl = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;
const endCouncil = (s: GameState) => s.players.filter((p) => !p.out).forEach((p) => applyAction(s, p.id, { type: 'ready' }));

function betroth(s: GameState) {
  applyAction(s, 'f', { type: 'proposeBetrothal', to: 't', myCard: card(s, 'f', 'Stevron'), theirCard: card(s, 't', 'Edmure'), iHost: true });
  applyAction(s, 't', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
  return s.betrothals[0];
}

describe('betrothals', () => {
  it('costs each house 1 Gold and is due at once between adults', () => {
    const s = setup();
    const b = betroth(s);
    expect(b.dueSince).toBe(1);
    expect(pl(s, 'f').gold).toBe(4);
    expect(pl(s, 't').gold).toBe(4);
  });
  it('counts down for children and charges the host Honour when overdue', () => {
    const s = setup();
    applyAction(s, 'f', { type: 'proposeBetrothal', to: 's', myCard: card(s, 'f', 'Roslin'), theirCard: card(s, 's', 'Robb'), iHost: false });
    applyAction(s, 's', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    expect(s.betrothals[0].dueSince).toBeNull();
    // Robb comes of age in 2 rounds; run rounds with no orders
    for (let i = 0; i < 9; i++) endCouncil(s);
    expect(s.round).toBe(4);
    expect(s.betrothals[0].dueSince).not.toBeNull();
    expect(pl(s, 's').honour).toBeLessThan(5); // Ned is Oathbound: late wedding cost double
  });
  it('breaking one costs Honour', () => {
    const s = setup();
    const b = betroth(s);
    applyAction(s, 't', { type: 'breakBetrothal', betrothalId: b.id });
    expect(pl(s, 't').honour).toBe(2);
    expect(s.betrothals).toHaveLength(0);
  });
});

describe('weddings', () => {
  it('seals a marriage, moves the spouse, and punishes owed guests who stay away', () => {
    const s = setup();
    applyAction(s, 't', { type: 'propose', kind: 'alliance', to: 's' });
    applyAction(s, 's', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    const b = betroth(s);
    applyAction(s, 'f', { type: 'holdWedding', betrothalId: b.id });
    expect(s.weddings[0].invited).toEqual(['s']);
    endCouncil(s);
    expect(s.agreements.some((g) => g.kind === 'marriage' && g.a === 'f' && g.b === 't')).toBe(true);
    expect(pl(s, 't').family.some((f) => f.name === 'Edmure')).toBe(false);
    expect(pl(s, 's').honour).toBe(3); // Oathbound: -1 doubled
    expect(pl(s, 'f').honour).toBe(1);
  });
  it('keeps the Red Wedding secret from other players', async () => {
    const { viewFor } = await import('./engine');
    const s = setup();
    const b = betroth(s);
    s.territories.the_twins.levies = 6;
    applyAction(s, 'f', { type: 'holdWedding', betrothalId: b.id, redWedding: true });
    expect(viewFor(s, 't').weddings[0].redWedding).toBe(false);
    expect(viewFor(s, 'f').weddings[0].redWedding).toBe(true);
  });
  it('the Red Wedding kills the guests, passes the lordship on and curses the host', () => {
    const s = setup();
    const b = betroth(s);
    applyAction(s, 'f', { type: 'holdWedding', betrothalId: b.id, redWedding: true });
    applyAction(s, 't', { type: 'rsvp', weddingId: s.weddings[0].id, attend: 'lord' });
    endCouncil(s);
    const tully = pl(s, 't');
    expect(tully.lordName).toBe('Brynden');
    expect(tully.family).toHaveLength(0);
    const frey = pl(s, 'f');
    expect(frey.honour).toBe(0);
    expect(frey.dread).toBe(5);
    expect(frey.marks).toContain('accursed');
    expect(s.agreements.some((g) => g.kind === 'marriage')).toBe(false);
  });
  it('needs 5 levies at the seat or the wedding simply goes ahead', () => {
    const s = setup();
    const b = betroth(s);
    s.territories.the_twins.levies = 4;
    applyAction(s, 'f', { type: 'holdWedding', betrothalId: b.id, redWedding: true });
    endCouncil(s);
    expect(pl(s, 'f').marks).not.toContain('accursed');
    expect(s.agreements.some((g) => g.kind === 'marriage')).toBe(true);
  });
  it('Oathbound and Just lords can never order one', () => {
    const s = setup();
    applyAction(s, 's', { type: 'proposeBetrothal', to: 't', myCard: card(s, 's', 'Robb'), theirCard: card(s, 't', 'Edmure'), iHost: true });
    applyAction(s, 't', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    expect(() => applyAction(s, 's', { type: 'holdWedding', betrothalId: s.betrothals[0].id, redWedding: true })).toThrow(RuleError);
  });
  it('extinguishes a house with no heirs left', () => {
    const s = createGame('g', [{ id: 'f', name: 'Fay', lord: 'frey' }, { id: 'r', name: 'Ray', lord: 'renly' }], { seed: 3 });
    pl(s, 'r').family.push({ id: 'x', name: 'Loras', childRounds: 0 });
    applyAction(s, 'f', { type: 'proposeBetrothal', to: 'r', myCard: card(s, 'f', 'Lothar'), theirCard: 'x', iHost: true });
    applyAction(s, 'r', { type: 'answer', proposalId: s.proposals[0].id, accept: true });
    s.territories.the_twins.levies = 6;
    applyAction(s, 'f', { type: 'holdWedding', betrothalId: s.betrothals[0].id, redWedding: true });
    applyAction(s, 'r', { type: 'rsvp', weddingId: s.weddings[0].id, attend: 'lord' });
    endCouncil(s);
    expect(pl(s, 'r').out).toBe(true);
    expect(s.territories.storms_end.owner).toBeNull();
  });
});

describe('marrying into a polity', () => {
  it('binds a neutral house by kinship, even for a feared lord', () => {
    const s = createGame('g', [{ id: 'l', name: 'Lia', lord: 'lannister' }, { id: 't', name: 'Tom', lord: 'tully' }], { seed: 5 });
    applyAction(s, 'l', { type: 'marryPolity', territory: 'banefort', familyId: card(s, 'l', 'Kevan') });
    expect(s.territories.banefort.boundTo).toBe('l');
    expect(s.territories.banefort.bond).toBe('kin');
    expect(pl(s, 'l').gold).toBe(2);
  });
});
