import type { GameView } from '../engine/engine';
import { LORDS, TERRITORIES, TERRITORY } from '../engine/data';
import type { Order } from '../engine/types';
import { POS, STRAITS } from './positions';

interface Props {
  game: GameView;
  you: string;
  selected: string | null;
  draftOrders: Order[];
  onSelect: (id: string) => void;
}

const REGION_LABELS: [string, number, number][] = [
  ['THE NORTH', 640, 330], ['IRON ISLANDS', 40, 520], ['RIVERLANDS', 480, 655], ['THE VALE', 780, 540],
  ['WESTERLANDS', 30, 1060], ['CROWNLANDS', 712, 818], ['THE REACH', 160, 1160], ['STORMLANDS', 740, 1000], ['DORNE', 630, 1462],
];

export function Board({ game, you, selected, draftOrders, onSelect }: Props) {
  const colorOf = (playerId: string | null) => {
    const p = game.players.find((x) => x.id === playerId);
    return p ? LORDS[p.lord].color : null;
  };
  const edges: [string, string][] = [];
  for (const t of TERRITORIES) for (const b of t.borders) if (t.id < b) edges.push([t.id, b]);
  const isStrait = (a: string, b: string) => STRAITS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

  return (
    <svg className="board" viewBox="0 0 900 1480" role="img" aria-label="Map of Westeros">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#f2e3b3" />
        </marker>
      </defs>
      {REGION_LABELS.map(([label, x, y]) => (
        <text key={label} x={x} y={y} className="region-label">{label}</text>
      ))}
      {edges.map(([a, b]) => (
        <line key={a + b} x1={POS[a][0]} y1={POS[a][1]} x2={POS[b][0]} y2={POS[b][1]}
          className={isStrait(a, b) ? 'edge strait' : 'edge'} />
      ))}
      {draftOrders.map((o, i) => {
        if (o.kind === 'hold') return null;
        const [x1, y1] = POS[o.from], [x2, y2] = POS[o.to];
        const len = Math.hypot(x2 - x1, y2 - y1), k = (len - 28) / len;
        return (
          <line key={i} x1={x1} y1={y1} x2={x1 + (x2 - x1) * k} y2={y1 + (y2 - y1) * k}
            className={o.kind === 'raid' ? 'order raid' : 'order'} markerEnd="url(#arrow)" />
        );
      })}
      {TERRITORIES.map((def) => {
        const t = game.territories[def.id];
        const [x, y] = POS[def.id];
        const fill = colorOf(t.owner) ?? '#5b5b5b';
        const ring = t.owner === null && t.boundTo ? colorOf(t.boundTo) : null;
        const mine = t.owner === you || (t.owner === null && t.boundTo === you);
        return (
          <g key={def.id} className="territory" onClick={() => onSelect(def.id)}>
            <circle cx={x} cy={y} r={selected === def.id ? 26 : 22} fill={fill}
              stroke={selected === def.id ? '#fff' : ring ?? (mine ? '#f2e3b3' : '#222')}
              strokeWidth={ring || selected === def.id ? 4 : 2} strokeDasharray={ring ? '5 3' : undefined} />
            {t.status === 'conquered' && <circle cx={x + 17} cy={y - 17} r={5} fill="#b33" stroke="#222" />}
            {def.notes.includes('seat') && <rect x={x - 5} y={y - 31} width={10} height={6} fill="#f2e3b3" />}
            <text x={x} y={y + 6} className="levies">{t.levies}</text>
            {game.players.filter((p) => !p.out && Object.values(p.locations).includes(def.id)).map((p, i) => (
              <text key={p.id} x={x - 24 - i * 12} y={y - 14} className="crown" fill={LORDS[p.lord].color}>♚</text>
            ))}
            <text x={x} y={y + 38} className="tname">{TERRITORY[def.id].name}</text>
          </g>
        );
      })}
    </svg>
  );
}
