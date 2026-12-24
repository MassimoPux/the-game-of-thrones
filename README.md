# Ravens and Crowns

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

## Not built yet

Betrothals, weddings and the Red Wedding; vassal players and rebellion; family members leading armies, capture and succession; landless houses; Jon Arryn's and Roose Bolton's and Olenna Tyrell's special abilities; the joint victory rule; allies fighting as one army. The full design is in the project's `game-concept.md`.
