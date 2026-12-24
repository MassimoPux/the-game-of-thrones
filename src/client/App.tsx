import { useEffect, useState } from 'react';
import type { GameView } from '../engine/engine';
import { LORD_IDS, LORDS, TERRITORY } from '../engine/data';
import type { Action, Order } from '../engine/types';
import type { ClientMessage, LobbyView } from '../server/protocol';
import { Board } from './Board';
import { useConnection } from './connection';

export function App() {
  const c = useConnection();
  return (
    <div className="app">
      {!c.connected && <div className="banner">Connecting to the server…</div>}
      {c.error && <div className="banner error">{c.error}</div>}
      {c.game && c.you ? <GameScreen game={c.game} you={c.you} act={(action) => c.send({ t: 'action', action })} leave={c.leave} />
        : c.lobby && c.you ? <Lobby lobby={c.lobby} you={c.you} send={c.send} leave={c.leave} />
        : <Home send={c.send} />}
    </div>
  );
}

// ------------------------------------------------------------ home

function Home({ send }: { send: (m: ClientMessage) => void }) {
  const [name, setName] = useState('');
  const [room, setRoom] = useState(new URLSearchParams(location.search).get('game') ?? '');
  const [target, setTarget] = useState(20);
  const [randomLords, setRandomLords] = useState(false);
  return (
    <div className="home">
      <h1>The Game Of Thrones</h1>
      <p className="muted">A game of war and politics in Westeros.</p>
      <label>Your name <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} /></label>
      <section className="card">
        <h2>New game</h2>
        <label>Territories to win
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {[15, 20, 25, 30].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={randomLords} onChange={(e) => setRandomLords(e.target.checked)} /> Assign lords at random</label>
        <button disabled={!name} onClick={() => send({ t: 'create', name, victoryTarget: target, randomLords })}>Create game</button>
      </section>
      <section className="card">
        <h2>Join a game</h2>
        <label>Game code <input value={room} onChange={(e) => setRoom(e.target.value.toUpperCase())} maxLength={5} /></label>
        <button disabled={!name || room.length !== 5} onClick={() => send({ t: 'join', roomId: room, name })}>Join</button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------ lobby

function Lobby({ lobby, you, send, leave }: { lobby: LobbyView; you: string; send: (m: ClientMessage) => void; leave: () => void }) {
  const isHost = lobby.hostId === you;
  const picker = lobby.pickOrder?.find((id) => !lobby.seats.find((s) => s.id === id)!.lord) ?? null;
  const taken = new Set(lobby.seats.map((s) => s.lord));
  const link = `${location.origin}${location.pathname}?game=${lobby.id}`;
  const seatName = (id: string) => lobby.seats.find((s) => s.id === id)!.name;
  return (
    <div className="lobby">
      <h1>Game {lobby.id}</h1>
      <p>Share this link with your friends: <code>{link}</code></p>
      <p className="muted">Win by holding King's Landing and {lobby.victoryTarget} territories. {lobby.randomLords ? 'Lords are assigned at random.' : 'Pick order is random, then everyone chooses.'}</p>
      <section className="card">
        <h2>Players</h2>
        <ol>
          {(lobby.pickOrder ?? lobby.seats.map((s) => s.id)).map((id) => {
            const s = lobby.seats.find((x) => x.id === id)!;
            return <li key={id}>{s.name}{id === lobby.hostId ? ' (host)' : ''}{id === you ? ' (you)' : ''} {s.lord ? `: ${LORDS[s.lord].name}` : id === picker ? ': choosing…' : ''}</li>;
          })}
        </ol>
        {isHost && !lobby.pickOrder && <button disabled={lobby.seats.length < 2} onClick={() => send({ t: 'beginPicking' })}>Everyone's here: choose lords</button>}
        {isHost && lobby.pickOrder && !picker && <button onClick={() => send({ t: 'start' })}>Start the game</button>}
        {!isHost && !picker && lobby.pickOrder && <p className="muted">Waiting for the host to start.</p>}
      </section>
      {picker && (
        <section className="card">
          <h2>{picker === you ? 'Choose your lord' : `${seatName(picker)} is choosing`}</h2>
          <div className="lords">
            {LORD_IDS.map((id) => {
              const l = LORDS[id];
              return (
                <button key={id} className="lord" style={{ borderColor: l.color }} disabled={picker !== you || taken.has(id)}
                  onClick={() => send({ t: 'pickLord', lord: id })}>
                  <strong>{l.name}</strong>
                  <span>{TERRITORY[l.seat].name} · {l.temperament} · Honour {l.honour} / Dread {l.dread}</span>
                  <span>{l.perk}</span>
                  <span className="muted">{l.drawback}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <button className="link" onClick={leave}>Leave game</button>
    </div>
  );
}

// ------------------------------------------------------------ game

const PHASE_HELP: Record<string, string> = {
  council: 'Council: talk, trade, and take one diplomacy action. Click a territory to see what you can do there.',
  muster: 'Muster: click your territories to place new levies. Everyone sees where you place them.',
  orders: 'Orders (secret): click one of your armies, then a target to march or raid. Send your orders, then press Ready.',
  ended: 'The game is over.',
};

function GameScreen({ game, you, act, leave }: { game: GameView; you: string; act: (a: Action) => void; leave: () => void }) {
  const me = game.players.find((p) => p.id === you)!;
  const [selected, setSelected] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [draft, setDraft] = useState<Order[]>(game.myOrders);
  const [count, setCount] = useState(1);
  const [commander, setCommander] = useState('');
  const [ransom, setRansom] = useState(3);

  useEffect(() => { setDraft(game.myOrders); setFrom(null); }, [game.round, game.phase]);

  const t = selected ? game.territories[selected] : null;
  const myVassals = game.players.filter((p) => p.liege === you && !p.out);
  const banners = (id: string) => {
    const x = game.territories[id];
    return !!x.owner && myVassals.some((v) => v.id === x.owner);
  };
  const commands = (id: string) => {
    const x = game.territories[id];
    return x.owner === you || (x.owner === null && x.boundTo === you) || banners(id);
  };
  const maxFrom = (id: string) => (banners(id) ? Math.floor(game.territories[id].levies / 2) : game.territories[id].levies) - committed(id);
  const myYield = game.yieldOffers.find((y) => y.player === you);
  const placeOf = (who: string) => (me.locations[who] ? TERRITORY[me.locations[who]].name : 'large');
  const leadersAt = (id: string) => Object.entries(me.locations)
    .filter(([who, at]) => at === id && (who === 'lord' || me.family.some((f) => f.id === who && f.childRounds === 0)))
    .map(([who]) => who);
  const whoName = (who: string) => (who === 'lord' ? me.lordName : me.family.find((f) => f.id === who)?.name ?? '?');
  const myCaptives = game.captives.filter((c) => c.heldBy === you);
  const committed = (id: string) => draft.filter((o) => o.kind === 'march' && o.from === id).reduce((n, o) => n + (o.kind === 'march' ? o.count : 0), 0);

  const onSelect = (id: string) => {
    setSelected(id);
    if (game.phase === 'muster' && game.territories[id].owner === you && me.musterPool > 0) act({ type: 'place', territory: id, count: 1 });
    if (game.phase === 'orders') {
      if (from && from !== id) return;
      if (commands(id)) { setFrom(id); setCount(Math.max(1, maxFrom(id))); }
    }
  };

  const ownerName = (id: string | null) => {
    const p = game.players.find((x) => x.id === id);
    return p ? `${p.name} (${LORDS[p.lord].house})` : null;
  };
  const others = game.players.filter((p) => p.id !== you && !p.out);
  const myProposals = game.proposals.filter((p) => p.to === you);
  const promised = (cardId: string) => game.betrothals.some((b) => b.hostCard === cardId || b.guestCard === cardId);
  const cardOf = (pid: string, cardId?: string) => game.players.find((p) => p.id === pid)?.family.find((f) => f.id === cardId)?.name ?? 'someone';
  const freeAdults = me.family.filter((f) => f.childRounds === 0 && !promised(f.id));
  const canRed = !['oathbound', 'just'].includes(LORDS[me.lord].temperament);
  const myBetrothals = game.betrothals.filter((b) => b.host === you || b.guest === you);
  const agreements = game.agreements.filter((g) => g.a === you || g.b === you);

  return (
    <div className="game">
      <Board game={game} you={you} selected={selected} draftOrders={game.phase === 'orders' ? draft : []} onSelect={onSelect} />
      <aside className="side">
        <header>
          <h2 style={{ color: LORDS[me.lord].color }}>{me.lordName} <span className="muted small">House {LORDS[me.lord].house}</span></h2>
          {me.marks.includes('accursed') && <p className="accursed">Accursed</p>}
          {me.liege && <p className="small">Sworn to {ownerName(me.liege)}: half your Gold goes to them as tribute, and they may call half your levies.{' '}
            {game.phase === 'council' && <button onClick={() => act({ type: 'rebel' })}>Rebel{(game.players.find((p) => p.id === me.liege)!.honour < me.honour) ? '' : ' (−2 Honour)'}</button>}</p>}
          {myVassals.length > 0 && <p className="small">Your sworn vassals: {myVassals.map((v) => ownerName(v.id)).join(', ')}. Click their land in the orders phase to call their banners.</p>}
          {myYield && game.phase === 'council' && (
            <p className="accursed small">{TERRITORY[myYield.seat].name} has fallen.{' '}
              <button onClick={() => act({ type: 'proposeFealty', to: myYield.to, iBend: true })}>Bend the knee to {ownerName(myYield.to)} to get it back</button></p>
          )}
          <div className="stats">
            <span>Gold {me.gold}</span><span>Grain {me.grain}</span><span>Honour {me.honour}</span><span>Dread {me.dread}</span>
            <span>Realm {game.realm[you]}/{game.victoryTarget}</span>
          </div>
          <p className="muted small">{me.lordCaptive ? `${me.lordName} is a captive of ${ownerName(game.captives.find((c) => c.house === you && c.isLord)?.heldBy ?? null)}` : `${me.lordName} is at ${placeOf('lord')}`}.
            {' '}Family: {me.family.length ? me.family.map((f) => `${f.name}${f.childRounds ? ` (of age in ${f.childRounds})` : ''}${promised(f.id) ? ', betrothed' : ''} at ${placeOf(f.id)}`).join('; ') : 'none'}.
            {game.captives.filter((c) => c.house === you && !c.isLord).map((c) => ` ${c.name} is held by ${ownerName(c.heldBy)}.`).join('')}</p>
        </header>

        <section className="card">
          <h3>Round {game.round}: {game.phase}</h3>
          <p className="muted">{PHASE_HELP[game.phase]}</p>
          {game.phase === 'ended' && <p><strong>Winner: {game.winners.map(ownerName).join(' and ')}</strong></p>}
          {game.phase === 'muster' && (
            <p>Levies to place: <strong>{me.musterPool}</strong>{' '}
              <button disabled={me.gold < 2} onClick={() => act({ type: 'buyLevies', count: 1 })}>Buy 1 levy (2 Gold)</button></p>
          )}
          {game.phase !== 'ended' && (
            <button className="primary" disabled={me.ready} onClick={() => act({ type: 'ready' })}>
              {me.ready ? 'Waiting for others…' : game.phase === 'muster' && me.musterPool > 0 ? 'Ready (rest go to your seat)' : 'Ready'}
            </button>
          )}
        </section>

        {t && selected && (
          <section className="card">
            <h3>{TERRITORY[selected].name} <span className="muted">House {TERRITORY[selected].house}</span></h3>
            <p className="muted">
              {TERRITORY[selected].region.replace('_', ' ')} · Fertility {Math.max(0, TERRITORY[selected].fertility - t.ruinF)}/{TERRITORY[selected].fertility} ·
              Population {Math.max(0, TERRITORY[selected].population - t.ruinP)}/{TERRITORY[selected].population} · {t.levies} levies
            </p>
            <p>{t.owner ? `Held by ${ownerName(t.owner)} (${t.status})` : t.boundTo ? `Neutral, ${t.bond === 'dread' ? 'submitted' : 'allied'} to ${ownerName(t.boundTo)}` : 'Neutral polity'}</p>
            {game.phase === 'council' && !me.usedDiplomacy && (
              <div className="buttons">
                {t.owner === null && !t.boundTo && <button onClick={() => act({ type: 'allyPolity', territory: selected })}>Offer alliance</button>}
                {t.owner === null && !t.boundTo && <button onClick={() => act({ type: 'demandSubmission', territory: selected })}>Demand submission</button>}
                {t.owner === null && t.boundTo === you && <button onClick={() => act({ type: 'vassalise', territory: selected })}>Make vassal</button>}
                {t.owner === null && !t.boundTo && selected !== 'kings_landing' && freeAdults.map((f) => (
                  <button key={f.id} onClick={() => act({ type: 'marryPolity', territory: selected, familyId: f.id })}>Marry {f.name} into House {TERRITORY[selected].house} (3 Gold, 2 Grain)</button>
                ))}
                {t.owner === you && t.status === 'conquered' && me.family.filter((f) => f.childRounds === 0).map((f) => (
                  <button key={f.id} onClick={() => act({ type: 'installLord', territory: selected, familyId: f.id })}>Install {f.name} as lord</button>
                ))}
                {t.owner === you && <button onClick={() => act({ type: 'raze', territory: selected })}>Raze (+3 Gold, +Dread)</button>}
              </div>
            )}
            {game.phase === 'council' && !me.usedDiplomacy && t.owner === you && t.status === 'conquered' && myCaptives.filter((c) => !c.isLord).map((c) => (
              <button key={c.id} onClick={() => act({ type: 'installCaptive', territory: selected, captiveId: c.id })}>Make captive {c.name} lord here (1 Gold, bound by fear)</button>
            ))}
            {game.phase === 'council' && t.owner === you && t.status === 'conquered' && myVassals.map((v) => (
              <button key={v.id} onClick={() => act({ type: 'grantLand', territory: selected, vassal: v.id })}>Grant to {v.name} ({LORDS[v.lord].house})</button>
            ))}
            {game.phase === 'council' && me.usedDiplomacy && <p className="muted">You've used your diplomacy action this round.</p>}
            {game.phase === 'orders' && from && from !== selected && (
              <div className="buttons">
                <p>From {TERRITORY[from].name} to {TERRITORY[selected].name}:</p>
                <label>Levies <input type="number" min={1} max={maxFrom(from)} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
                {!banners(from) && leadersAt(from).length > 0 && (
                  <label>Led by
                    <select value={commander} onChange={(e) => setCommander(e.target.value)}>
                      <option value="">Nobody</option>
                      {leadersAt(from).filter((w) => !draft.some((o) => o.kind === 'march' && o.commander === w)).map((w) => <option key={w} value={w}>{whoName(w)} (+1 die)</option>)}
                    </select>
                  </label>
                )}
                <button onClick={() => { setDraft([...draft, { kind: 'march', from, to: selected, count, ...(commander && !banners(from) ? { commander } : {}) }]); setFrom(null); setCommander(''); }}>March</button>
                {!banners(from) && <button onClick={() => { setDraft([...draft, { kind: 'raid', from, to: selected }]); setFrom(null); }}>Raid</button>}
              </div>
            )}
            {game.phase === 'orders' && from === selected && (
              <div className="buttons">
                <p>Now click a target for {TERRITORY[from].name}'s army.{banners(from) ? ` You can call up to half its levies (${maxFrom(from)}).` : ''}</p>
                {!banners(from) && <button onClick={() => { setDraft([...draft, { kind: 'hold', from }]); setFrom(null); }}>Hold (+1 defence)</button>}
                <button onClick={() => setFrom(null)}>Cancel</button>
              </div>
            )}
          </section>
        )}

        {game.phase === 'orders' && (
          <section className="card">
            <h3>Your secret orders</h3>
            {draft.length === 0 && <p className="muted">No orders yet. Armies without orders stay put.</p>}
            <ul>
              {draft.map((o, i) => (
                <li key={i}>
                  {o.kind === 'hold' ? `${TERRITORY[o.from].name} holds` : o.kind === 'raid' ? `${TERRITORY[o.from].name} raids ${TERRITORY[o.to].name}` : `${o.count} from ${TERRITORY[o.from].name} march on ${TERRITORY[o.to].name}${o.commander ? `, led by ${whoName(o.commander)}` : ''}`}
                  {' '}<button className="link" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>remove</button>
                </li>
              ))}
            </ul>
            <button disabled={me.ready} onClick={() => act({ type: 'setOrders', orders: draft })}>Send orders</button>
            {JSON.stringify(draft) !== JSON.stringify(game.myOrders) && <span className="muted"> Not sent yet</span>}
          </section>
        )}

        {game.phase === 'council' && (
          <section className="card">
            <h3>Other houses</h3>
            {myProposals.map((pr) => (
              <p key={pr.id}>{ownerName(pr.from)} offers {pr.kind === 'betrothal'
                ? `to betroth ${cardOf(pr.from, pr.fromCard)} to your ${cardOf(you, pr.toCard)}, with ${pr.host === you ? 'you' : 'them'} hosting the wedding (1 Gold each)`
                : pr.kind === 'ransom' ? `to free ${game.captives.find((c) => c.id === pr.captive)?.name ?? 'a captive'} for ${pr.gold} Gold`
                : pr.kind === 'fealty' ? (pr.vassal === you ? 'to take you as their sworn vassal (you would bend the knee)' : 'to bend the knee to you as your vassal')
                : `a ${pr.kind}`}.{' '}
                <button onClick={() => act({ type: 'answer', proposalId: pr.id, accept: true })}>Accept</button>
                <button onClick={() => act({ type: 'answer', proposalId: pr.id, accept: false })}>Refuse</button></p>
            ))}
            {others.map((p) => <HouseRow key={p.id} game={game} you={you} name={ownerName(p.id)!} id={p.id} act={act} />)}
          </section>
        )}

        {myCaptives.length > 0 && (
          <section className="card">
            <h3>Your captives</h3>
            {myCaptives.map((c) => (
              <div key={c.id} className="house-row">
                <p>{c.name} of {ownerName(c.house)}{c.isLord ? ', their ruling lord' : ''}{c.hostage ? ' (a hostage in your care)' : ''}</p>
                {game.phase === 'council' && (
                  <div className="buttons">
                    <button onClick={() => act({ type: 'releaseCaptive', captiveId: c.id })}>Release (+1 Honour)</button>
                    <button onClick={() => act({ type: 'executeCaptive', captiveId: c.id })}>Execute ({c.hostage ? '−2 Honour, +2 Dread' : '−1 Honour, +1 Dread'})</button>
                    <label>Ransom for <input type="number" min={1} value={ransom} onChange={(e) => setRansom(Number(e.target.value))} /> Gold</label>
                    <button onClick={() => act({ type: 'offerRansom', captiveId: c.id, gold: ransom })}>Offer</button>
                  </div>
                )}
              </div>
            ))}
            {game.phase === 'council' && <p className="muted small">To make a captive a lord, click land you conquered.</p>}
          </section>
        )}

        {(myBetrothals.length > 0 || game.weddings.length > 0) && (
          <section className="card">
            <h3>Betrothals and weddings</h3>
            {myBetrothals.map((b) => {
              const wedding = game.weddings.find((w) => w.betrothalId === b.id);
              return (
                <div key={b.id} className="house-row">
                  <p>{cardOf(b.host, b.hostCard)} ({ownerName(b.host)}) and {cardOf(b.guest, b.guestCard)} ({ownerName(b.guest)}):{' '}
                    {wedding ? 'wedding at the end of this council' : b.dueSince ? (game.round > b.dueSince ? 'wedding OVERDUE' : 'wedding due this round') : 'waiting for them to come of age'}</p>
                  {game.phase === 'council' && b.host === you && b.dueSince && !wedding && !me.usedDiplomacy && (
                    <div className="buttons">
                      <button onClick={() => act({ type: 'holdWedding', betrothalId: b.id })}>Hold the wedding (3 Gold, 2 Grain)</button>
                    </div>
                  )}
                  {game.phase === 'council' && !wedding && <button className="link" onClick={() => act({ type: 'breakBetrothal', betrothalId: b.id })}>Break betrothal (Honour)</button>}
                </div>
              );
            })}
            {game.weddings.map((w) => {
              const invited = w.guest === you || w.invited.includes(you);
              const answer = w.rsvp[you] ?? 'skip';
              return (
                <div key={w.id} className="house-row">
                  <p><strong>Wedding at {TERRITORY[LORDS[game.players.find((p) => p.id === w.host)!.lord].seat].name}</strong>: {cardOf(w.host, w.hostCard)} weds {cardOf(w.guest, w.guestCard)}.
                    {w.invited.length > 0 && ` Owed guests: ${w.invited.map(ownerName).join(', ')}.`}</p>
                  {w.host === you && canRed && (
                    <label className="check red"><input type="checkbox" checked={w.redWedding} onChange={(e) => act({ type: 'setRedWedding', weddingId: w.id, on: e.target.checked })} />
                      Red Wedding (secret): kill every guest. Needs 5 levies at your seat. Honour to 0, Accursed forever.</label>
                  )}
                  {invited && game.phase === 'council' && (
                    <label>Send to the wedding
                      <select value={answer} onChange={(e) => act({ type: 'rsvp', weddingId: w.id, attend: e.target.value })}>
                        <option value="skip">Nobody{w.invited.includes(you) ? ' (−1 Honour)' : ''}</option>
                        <option value="lord">{me.lordName} (your lord)</option>
                        {me.family.filter((f) => f.id !== w.guestCard).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
          </section>
        )}

        <section className="card">
          <h3>Houses</h3>
          <ul className="players">
            {game.players.map((p) => (
              <li key={p.id} className={p.out ? 'out' : ''}>
                <span className="dot" style={{ background: LORDS[p.lord].color }} />
                {p.name} · {p.lordName}{p.marks.includes('accursed') ? ' (Accursed)' : ''}{p.liege ? ` · sworn to ${game.players.find((x) => x.id === p.liege)!.name}` : ''} · realm {game.realm[p.id]} · H{p.honour} D{p.dread}
                {p.ready ? ' ✓' : ''}{game.phase === 'orders' && game.ordersGiven[p.id] ? ' (orders in)' : ''}
              </li>
            ))}
          </ul>
          {agreements.length > 0 && <p className="muted">Your agreements: {agreements.map((g) => `${g.kind} with ${ownerName(g.a === you ? g.b : g.a)}${g.expires ? ` until round ${g.expires}` : ''}`).join('; ')}</p>}
        </section>

        <section className="card log">
          <h3>Ravens</h3>
          {[...game.log].reverse().slice(0, 40).map((l, i) => <p key={i}><span className="muted">R{l.round}</span> {l.text}</p>)}
        </section>
        <button className="link" onClick={leave}>Leave game</button>
      </aside>
    </div>
  );
}

function HouseRow({ game, you, name, id, act }: { game: GameView; you: string; name: string; id: string; act: (a: Action) => void }) {
  const [gold, setGold] = useState(0);
  const [grain, setGrain] = useState(0);
  const promised = (cardId: string) => game.betrothals.some((b) => b.hostCard === cardId || b.guestCard === cardId);
  const mine = game.players.find((p) => p.id === you)!.family.filter((f) => !promised(f.id));
  const theirs = game.players.find((p) => p.id === id)!.family.filter((f) => !promised(f.id));
  const [myCard, setMyCard] = useState('');
  const [theirCard, setTheirCard] = useState('');
  const [iHost, setIHost] = useState(true);
  return (
    <div className="house-row">
      <strong>{name}</strong>
      <div className="buttons">
        <button onClick={() => act({ type: 'propose', kind: 'pact', to: id })}>Propose pact</button>
        <button onClick={() => act({ type: 'propose', kind: 'alliance', to: id })}>Propose alliance</button>
        <button onClick={() => act({ type: 'proposeFealty', to: id, iBend: true })}>Offer to bend the knee</button>
        <button onClick={() => act({ type: 'proposeFealty', to: id, iBend: false })}>Demand they bend the knee</button>
      </div>
      <div className="buttons">
        <label>Gold <input type="number" min={0} value={gold} onChange={(e) => setGold(Number(e.target.value))} /></label>
        <label>Grain <input type="number" min={0} value={grain} onChange={(e) => setGrain(Number(e.target.value))} /></label>
        <button disabled={!gold && !grain} onClick={() => { act({ type: 'trade', to: id, gold, grain }); setGold(0); setGrain(0); }}>Give</button>
      </div>
      {mine.length > 0 && theirs.length > 0 && (
        <div className="buttons">
          <select value={myCard} onChange={(e) => setMyCard(e.target.value)}>
            <option value="">Your family…</option>
            {mine.map((f) => <option key={f.id} value={f.id}>{f.name}{f.childRounds ? ` (${f.childRounds})` : ''}</option>)}
          </select>
          <select value={theirCard} onChange={(e) => setTheirCard(e.target.value)}>
            <option value="">Theirs…</option>
            {theirs.map((f) => <option key={f.id} value={f.id}>{f.name}{f.childRounds ? ` (${f.childRounds})` : ''}</option>)}
          </select>
          <select value={iHost ? 'me' : 'them'} onChange={(e) => setIHost(e.target.value === 'me')}>
            <option value="me">You host</option>
            <option value="them">They host</option>
          </select>
          <button disabled={!myCard || !theirCard} onClick={() => act({ type: 'proposeBetrothal', to: id, myCard, theirCard, iHost })}>Propose betrothal</button>
        </div>
      )}
    </div>
  );
}
