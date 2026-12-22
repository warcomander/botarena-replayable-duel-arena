# botarena-replayable-duel-arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/warcomander/botarena-replayable-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/warcomander/botarena-replayable-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies
bid on 30 delivery orders in sealed-bid duels: watch a duel live, replay a loss
move by move from its seed, run the round-robin leaderboard, and compare two
versions of your own bot on identical tasks. Static files only: no build step,
no network request, no sign-in, no tracking.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Any static HTTP server over `game/` works the same way. The entry program
(Node 22, standard library only) hands the app in:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Tests for the duel rules:

```sh
node --test tests/engine.test.mjs
```

## The duel

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units**. Cost is **3 points per
  unit**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, and hand in one hidden whole-number bid, or pass.
- A bid is valid only **above cost**, **at or below the ceiling**, and only
  with **enough capacity left**. An order with no valid bid goes to nobody.
- The **lowest valid bid wins**; on equal bids **seat A has fixed priority**
  (shown in the app). The winner spends the capacity and earns **bid − cost**.
- The same 30 orders are played **twice with the seats swapped**, capacity
  reset to 24 each leg. Higher total score wins; equal totals draw.

**Determinism:** the same seed and the same two bots always produce exactly
the same duel log. The seed and a short hash of the log are shown on the arena
and replay screens, and an imported log is re-hashed before it opens, so an
edited log is caught.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through both legs with bids, winner, capacity left and
   running score visible, plus an order map and running-score chart.
2. **Replay** — reopen any finished duel from its seed, step order by order,
   and read why each order was won or lost (undercut, tie priority, pass,
   invalid bid, no valid bid).
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, several seeds) with wins, draws, losses, league points
   (3 per win, 1 per draw), average score, and a head-to-head matrix.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see the score difference per opponent
   and the list of orders where the result changed, biggest swing first.
5. **Developer** — the bot interface, the enforced rules, and JSON export /
   import of a full duel log with hash verification.

## Built-in bots

Six deterministic reference bots ship with the app: **Sprint** (bids low, wins
volume on efficient orders), **Marge** (bids for margin), **Taktik** (adapts
to remaining capacity and orders left), **Zufall-fix** (seeded pseudo-random),
**Scharf** (undercuts the opponent's habit) and **Reserve** (waits for fat
orders). Taktik, Marge, Sprint and Scharf also ship a tuned **v2** for the
version comparison.

## The bot interface

A bot is a JavaScript object with a `bid(state)` function. It receives the
visible state and returns one hidden whole-number bid, or `null` to pass:

```js
export const myBot = {
  id: "my-bot",
  name: "MyBot",
  bid(state) {
    // state = { seed, leg, seat, orderIndex, ordersLeft,
    //           size, ceiling, cost, capacityLeft, score, history }
    const headroom = state.ceiling - state.cost;
    const scarce = state.capacityLeft < state.ordersLeft;
    const share = scarce ? 0.6 : 0.3;      // sell scarce capacity dear
    const bid = state.cost + Math.max(1, Math.round(headroom * share));
    return bid <= state.ceiling ? bid : null;  // null = pass
  },
};
```

To add a bot: define it in `game/src/reference-bots.js` and add it to
`REFERENCE_BOTS`. It immediately joins the arena selects, the round-robin
leaderboard and the version comparison. Keep it deterministic — the same
state must always earn the same bid, or replays stop being replays.

## Layout

- `game/index.html`, `game/styles.css` — the app shell
- `game/src/duel-engine.js` — order dealing, bid validation, legs, duel log, hash
- `game/src/reference-bots.js` — the six built-in bots and their v2 tunings
- `game/src/league-and-compare.js` — round-robin leaderboard, version comparison
- `game/src/duel-log-io.js` — JSON export/import with hash verification
- `game/src/arena-app.js` — the five screens
- `main.ts` — entry program: copies `game/` + `screenshots/` to `/output`, writes `dossier.json`
- `tests/engine.test.mjs` — the brief's rules as executable tests

MIT licensed. No external libraries, fonts or assets: everything is original
code in this repository, plus make.fun's vendored `vendor/makefun-game.ts`
dossier library, used unchanged as the kit requires.

---

<sub>Entered on [make.fun](https://make.fun/?ref=warcomander&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
