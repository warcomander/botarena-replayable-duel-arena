# botarena-replayable-duel-arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/warcomander/botarena-replayable-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/warcomander/botarena-replayable-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot
strategies bid on 30 delivery orders in sealed-bid duels: watch a duel
live, replay a loss move by move from its seed, run the round-robin
leaderboard, and compare two versions of your own bot on identical
tasks. Static files only: no build step, no network request, no
sign-in, no tracking.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Any static HTTP server over `game/` works the same way.

## The discipline: sealed-bid delivery orders

- A duel has exactly 30 delivery orders. Each order needs 1 to 5
  capacity units and pays at most 8 to 28 points.
- Each bot starts each leg with 24 capacity units.
- On every order both bots see the order size, the price ceiling and
  their own remaining capacity. Each submits one hidden integer bid,
  or passes.
- A bid is valid only if it is above the bot's cost (3 points per
  capacity unit), not above the price ceiling, and the bot has enough
  capacity left.
- The lowest valid bid wins the order. On equal bids seat A has fixed
  priority (shown on screen).
- The winner spends the capacity and earns its own bid minus its cost.
- The same order sequence is played twice with the seats swapped and
  capacity reset. Higher total wins; equal totals draw. An order with
  no valid bid goes to nobody.

## Screens

1. **Arena / live duel** — choose bot X, bot Y and a seed; play, pause,
   step forward and back order by order with both revealed bids, the
   winner, capacity ticks, running score, a 60-cell order map and a
   score-gap momentum chart.
2. **Replay** — open any finished duel from its seed, scrub or step
   through every order, jump to the turning point (largest score-gap
   swing), and read why each order was won or lost. Seed and duel-log
   hash are shown large.
3. **Leaderboard** — round-robin of all 8 built-in bots, each pair in
   both seat orders (56 duels), with wins/draws/losses, league points
   (3/1/0), average score, and scouting columns (orders won, capacity
   used, typical margin, pass rate) plus a points-taken matrix.
4. **Version comparison** — run bot version X and version Y against
   the same three opponents on the same seeds in both seat orders;
   see the score difference per opponent and the orders whose result
   changed, biggest gains first. Every shipped v2 outscores its v1.
5. **Developer** — the bot interface, a validated add-a-bot box, and
   JSON export/import of a full duel log. Import replays the seed and
   refuses the log if the rebuilt hash differs.

## Built-in bots

Eight deterministic reference bots — Sprint, Marge, Taktik, Zufall-fix
(seeded pseudo-random), Scharf, Reserve, Geduld, Blitz — plus v2
successors for Sprint, Marge, Taktik, Scharf and Geduld. Capacity is
scarcer than orders (24 units against 30 orders a leg), so the league
rewards pricing per capacity unit over winning volume.

## Bot interface

A bot is a JavaScript object whose `bid(state)` returns an integer bid
or `null` to pass:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  tagline: "Prices per capacity unit",
  bid(state) {
    if (state.order.size > 3 && state.ordersLeft > 5) return null;
    return state.cost + 2 * state.order.size + 2;
  },
};
```

`state` carries `leg`, `seat`, `order {index, size, ceiling}`, `cost`,
`capacityLeft`, `ordersLeft`, `ownScore`, `oppScore` and the revealed
`history` of earlier orders this leg. Bots must be deterministic:
same state, same bid, or replays stop proving anything. Add a bot in
`game/src/reference-bots-and-versions.js`, or paste one into the
Developer screen to try it immediately.

## Determinism

The same seed and the same two bots always produce exactly the same
duel log. The replay screen shows the seed and a 12-digit hash of the
log; export/import verifies that hash by replaying the seed.

## Layout

- `game/` — the app: `index.html`, `styles.css`, and ES modules under
  `game/src/` (sealed-bid engine, bot interface, reference bots,
  round-robin league, version comparison, duel-log export/import,
  screens). No build step.
- `main.ts` — entry program (Node 22) that copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json`.
- `tests/engine.test.mjs` — rule, determinism, league, comparison and
  log-verification tests: `node --test tests/engine.test.mjs`.
- `vendor/makefun-game.ts` — make.fun's game library, unchanged.

## License

MIT — see `LICENSE`.
