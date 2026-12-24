# The Game Of Thrones

A Risk-style online game of war and politics in Westeros, for 2 to 11 players. Private fan project, not for distribution.

## Play locally

```bash
npm install
npm run build   # builds the browser client into dist/client
npm start       # serves the game on http://localhost:3000
```

One player creates a game and shares the link (or 5-letter code). Everyone joins, the host starts lord selection (random pick order, or fully random lords), then starts the game.

For development, `npm run dev` runs the server with auto-reload and the Vite dev server with hot reload on http://localhost:5173.

```bash
npm test          # rules engine tests
npm run typecheck
```

## How it's built

| Path | What it is |
|---|---|
| `src/engine/` | The rules: pure TypeScript, no networking. `territories.json` holds every territory's house, region, Fertility, Population, borders and sea zones. `data.ts` holds the lords. `engine.ts` runs rounds, diplomacy, battles and victory |
| `src/server/` | Node server: lobbies, lord picking, and the game over WebSockets. Each player only receives their own secret orders. Games are saved to `saves/` so a restart doesn't lose them |
| `src/client/` | React browser client with the clickable map |

## A round

1. **Harvest** (automatic): Grain from Fertility, Gold from Population, upkeep, neutral polities grow, ruined land recovers.
2. **Council** (public): pacts, alliances, trades, and one diplomacy action: ally a polity (Honour), demand submission (Dread), make a vassal, install a family member as lord, or raze.
3. **Muster** (public): place new levies, or buy more for 2 Gold each.
4. **Orders** (secret): march, raid or hold. All orders are revealed together and battles are fought with Risk dice.

Win by holding King's Landing plus the chosen number of territories (15, 20, 25 or 30) at the end of a round.

## Marriages

- **Betrothals** pair a family member from each house (1 Gold each). Children count down to coming of age; once both are adults the host must hold the wedding, losing 1 Honour each round it's late. Breaking a betrothal, or attacking your betrothed house, costs Honour.
- **Weddings** (diplomacy action, 3 Gold + 2 Grain at the host's seat) resolve at the end of the council. Allies of either house are owed an invitation and lose 1 Honour if they send nobody. A sealed marriage is a permanent alliance and the spouse leaves their family for the host's.
- **Marrying into a neutral house** (diplomacy action, 3 Gold + 2 Grain) binds it to you by kinship, even if you're feared.
- **The Red Wedding** is a secret option for the host (never Oathbound or Just lords). With 5+ levies at the seat, every guest at the feast dies, including any lord who came. The host's Honour drops to 0, they gain Dread and the permanent Accursed mark: anyone may break faith with them without shame, and no one owes their weddings again.
- **Succession:** when a lord dies, the eldest adult family member takes over. A house with nobody left is extinguished and its lands go neutral.

## Not built yet

Vassal players and rebellion; family members leading armies, capture and succession; landless houses; Jon Arryn's and Roose Bolton's and Olenna Tyrell's special abilities; the joint victory rule; allies fighting as one army. The full design is in the project's `game-concept.md`.
