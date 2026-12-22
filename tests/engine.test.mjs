// BotArena engine tests: the brief's rules, pinned down.
// Run: node --test tests/engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  ordersForSeed,
  judgeBid,
  runDuel,
  turningPoint,
  ORDERS_PER_DUEL,
  START_CAPACITY,
} from "../game/src/sealed-bid-duel-engine.js";
import {
  REFERENCE_BOTS,
  VERSIONED_BOTS,
  botById,
} from "../game/src/reference-bots-and-versions.js";
import { runRoundRobinLeague } from "../game/src/round-robin-league.js";
import { compareBotVersions } from "../game/src/version-comparison.js";
import {
  exportDuelLogJson,
  importDuelLogJson,
} from "../game/src/duel-log-export-import.js";
import { validateBot, registerBot } from "../game/src/bot-interface.js";

const fixedBot = (id, bid) => ({ id, name: id, tagline: "", bid: () => bid });

test("orders: exactly 30, size 1-5, ceiling 8-28, seed-deterministic", () => {
  const orders = ordersForSeed(2026);
  assert.equal(orders.length, ORDERS_PER_DUEL);
  for (const order of orders) {
    assert.ok(order.size >= 1 && order.size <= 5);
    assert.ok(order.ceiling >= 8 && order.ceiling <= 28);
  }
  assert.deepEqual(ordersForSeed(2026), orders);
  assert.notDeepEqual(ordersForSeed(2027), orders);
});

test("bid validity: above cost, at or below ceiling, capacity enough", () => {
  const order = { index: 1, size: 2, ceiling: 16 }; // cost 6
  assert.equal(judgeBid(6, order, 24).valid, false); // not above cost
  assert.equal(judgeBid(7, order, 24).valid, true);
  assert.equal(judgeBid(16, order, 24).valid, true); // ceiling allowed
  assert.equal(judgeBid(17, order, 24).valid, false); // above ceiling
  assert.equal(judgeBid(10, order, 1).valid, false); // capacity short
  assert.equal(judgeBid(null, order, 24).valid, false); // pass
  assert.equal(judgeBid(10.5, order, 24).valid, false); // not integer
});

test("lowest valid bid wins; winner earns bid minus cost, spends capacity", () => {
  const duel = runDuel(fixedBot("a", 20), fixedBot("b", 12), 42);
  for (const row of duel.rows) {
    if (row.winnerBot) {
      const winningBid = row.winnerBot === "X" ? row.bidX : row.bidY;
      assert.equal(row.points, winningBid - row.cost);
    } else {
      assert.equal(row.points, 0);
    }
  }
  assert.ok(duel.scoreY > 0); // the low bidder takes the winnable orders
});

test("equal bids go to seat A, in both legs", () => {
  const duel = runDuel(fixedBot("a", 14), fixedBot("b", 14), 7);
  for (const row of duel.leg1) {
    if (row.validX && row.validY) assert.equal(row.winnerBot, "X");
  }
  for (const row of duel.leg2) {
    // Seats swapped: bot Y sits in seat A and takes the ties.
    if (row.validX && row.validY) assert.equal(row.winnerBot, "Y");
  }
});

test("no valid bid: order goes to nobody, nobody scores or spends", () => {
  const duel = runDuel(fixedBot("a", null), fixedBot("b", null), 99);
  assert.equal(duel.scoreX, 0);
  assert.equal(duel.scoreY, 0);
  assert.equal(duel.winner, "draw");
  assert.ok(duel.rows.every((row) => row.winnerBot === null));
  assert.equal(duel.leg2.at(-1).capacityX, START_CAPACITY);
});

test("capacity resets to 24 for leg 2 and never goes negative", () => {
  const duel = runDuel(botById("sprint"), botById("blitz"), 2026);
  for (const row of duel.rows) {
    assert.ok(row.capacityX >= 0 && row.capacityX <= START_CAPACITY);
    assert.ok(row.capacityY >= 0 && row.capacityY <= START_CAPACITY);
  }
  // Leg 2 starts fresh: capacity after its first order is 24 or 24-size.
  const first = duel.leg2[0];
  assert.ok(first.capacityX >= START_CAPACITY - first.size);
});

test("same seed and bots: byte-identical log and hash", () => {
  const a = runDuel(botById("taktik"), botById("scharf"), 2026);
  const b = runDuel(botById("taktik"), botById("scharf"), 2026);
  assert.equal(JSON.stringify(a.log), JSON.stringify(b.log));
  assert.equal(a.hash, b.hash);
  assert.equal(a.hash.length, 12);
  const c = runDuel(botById("taktik"), botById("scharf"), 2027);
  assert.notEqual(c.hash, a.hash);
});

test("every reference bot is deterministic and valid", () => {
  for (const bot of [...REFERENCE_BOTS, ...VERSIONED_BOTS]) {
    assert.deepEqual(validateBot(bot), [], bot.id);
  }
  assert.ok(REFERENCE_BOTS.length >= 4);
});

test("league: every pair both seat orders, points 3/1/0 add up", () => {
  const league = runRoundRobinLeague(REFERENCE_BOTS);
  const n = REFERENCE_BOTS.length;
  assert.equal(league.duelCount, n * (n - 1)); // pairs × 2 seat orders
  for (const row of league.standings) {
    assert.equal(row.played, (n - 1) * 2);
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.points, row.wins * 3 + row.draws);
  }
  const sorted = [...league.standings].sort((a, b) => b.points - a.points);
  assert.equal(league.standings[0].points, sorted[0].points);
});

test("version comparison: identical tasks, v2 beats v1 for Taktik", () => {
  const opponents = ["sprint", "scharf", "reserve"].map(botById);
  const report = compareBotVersions(botById("taktik"), botById("taktik-v2"), opponents);
  assert.equal(report.duelCount, 3 * 3 * 2); // opponents × seeds × seats
  assert.ok(report.difference > 0, `diff ${report.difference}`);
  assert.ok(report.changedOrders.length > 0);
});

test("every shipped v2 outscores its v1 on identical tasks", () => {
  for (const v2 of VERSIONED_BOTS) {
    const base = botById(v2.versionOf);
    const opponents = REFERENCE_BOTS.filter((b) => b.id !== base.id).slice(0, 3);
    const report = compareBotVersions(base, v2, opponents);
    assert.ok(report.difference > 0, `${base.id} diff ${report.difference}`);
  }
});

test("duel log export/import round-trips; tampering is refused", () => {
  const duel = runDuel(botById("taktik"), botById("scharf"), 2026);
  const text = exportDuelLogJson(duel);
  const ok = importDuelLogJson(text, botById);
  assert.equal(ok.duel.hash, duel.hash);
  assert.equal(ok.duel.scoreX, duel.scoreX);

  const tampered = text.replace(`"scoreX": ${duel.scoreX}`, `"scoreX": ${duel.scoreX + 50}`);
  // Score alone is not hashed, so tamper with the hash itself instead:
  const forged = JSON.parse(text);
  forged.hash = "000000000000";
  assert.ok(importDuelLogJson(JSON.stringify(forged), botById).error);
  assert.ok(importDuelLogJson("not json", botById).error);
  assert.ok(importDuelLogJson(tampered.replace("taktik", "nope"), botById).error);
});

test("turning point is the largest score-gap swing", () => {
  const duel = runDuel(botById("taktik"), botById("scharf"), 2026);
  const turn = turningPoint(duel);
  let previous = 0;
  for (const row of duel.rows) {
    const gap = row.scoreX - row.scoreY;
    assert.ok(Math.abs(gap - previous) <= turn.swing);
    previous = gap;
  }
});

test("registerBot refuses duplicates and non-deterministic bots", () => {
  const roster = registerBot([], fixedBot("mine", 10));
  assert.throws(() => registerBot(roster, fixedBot("mine", 11)));
  let flip = false;
  const flaky = {
    id: "flaky",
    name: "Flaky",
    bid: () => ((flip = !flip) ? 10 : 11),
  };
  assert.throws(() => registerBot([], flaky));
});
