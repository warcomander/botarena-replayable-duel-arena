// BotArena engine tests: the brief's rules, checked exactly.
// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createOrderSequence, runDuel, validateBid, hashDuelLog,
  ORDERS_PER_DUEL, START_CAPACITY,
} from "../game/src/duel-engine.js";
import { REFERENCE_BOTS, botTaktik, botTaktikV2, botSprint, botMarge } from "../game/src/reference-bots.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "../game/src/league-and-compare.js";
import { exportDuelLogJson, importDuelLogJson } from "../game/src/duel-log-io.js";

test("30 orders, size 1..5, ceiling 8..28, cost 3 per unit", () => {
  for (const seed of [1, 7, 424242, 999999]) {
    const orders = createOrderSequence(seed);
    assert.equal(orders.length, ORDERS_PER_DUEL);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
      assert.equal(o.cost, o.size * 3);
    }
  }
});

test("same seed deals the same orders; different seed differs", () => {
  assert.deepEqual(createOrderSequence(42), createOrderSequence(42));
  assert.notDeepEqual(createOrderSequence(42), createOrderSequence(43));
});

test("bid validity: above cost, at or below ceiling, capacity to carry", () => {
  const order = { index: 0, size: 2, ceiling: 14, cost: 6 };
  assert.equal(validateBid(6, order, 24).valid, false); // equal to cost is not above cost
  assert.equal(validateBid(7, order, 24).valid, true);
  assert.equal(validateBid(14, order, 24).valid, true);
  assert.equal(validateBid(15, order, 24).valid, false);
  assert.equal(validateBid(10, order, 1).valid, false); // not enough capacity
  assert.equal(validateBid(null, order, 24).valid, false);
  assert.equal(validateBid(10.5, order, 24).valid, false);
});

test("duel is deterministic: same seed and bots, same log and hash", () => {
  const a = runDuel(botTaktik, botSprint, 424242);
  const b = runDuel(botTaktik, botSprint, 424242);
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.legs, b.legs);
  assert.equal(hashDuelLog(a), a.hash);
});

test("seats swap between legs and capacity resets to 24", () => {
  const log = runDuel(botTaktik, botMarge, 1234);
  assert.equal(log.legs[0].seatA, "taktik");
  assert.equal(log.legs[1].seatA, "marge");
  assert.equal(log.legs[1].seatB, "taktik");
  for (const leg of log.legs) {
    assert.equal(leg.orders.length, 30);
    for (const o of leg.orders) {
      assert.ok(o.capacityA >= 0 && o.capacityA <= START_CAPACITY);
      assert.ok(o.capacityB >= 0 && o.capacityB <= START_CAPACITY);
    }
  }
});

test("winner earns bid minus cost; totals add up; equal bids go to seat A", () => {
  const mirror = { id: "mirror", name: "Mirror", bid: (s) => Math.min(s.ceiling, s.cost + 2) };
  const log = runDuel(mirror, mirror, 77);
  for (const leg of log.legs) {
    for (const o of leg.orders) {
      if (o.winner) assert.equal(o.profit, (o.winner === "A" ? o.bidA : o.bidB) - o.cost);
      if (o.validA && o.validB && o.bidA === o.bidB) assert.equal(o.winner, "A");
    }
  }
  assert.equal(log.scoreA, log.legs[0].scoreA + log.legs[1].scoreB);
  assert.equal(log.scoreB, log.legs[0].scoreB + log.legs[1].scoreA);
});

test("an order with no valid bid goes to nobody", () => {
  const passer = { id: "passer", name: "Passer", bid: () => null };
  const log = runDuel(passer, passer, 5);
  assert.equal(log.scoreA, 0);
  assert.equal(log.scoreB, 0);
  assert.equal(log.winner, null);
  assert.ok(log.legs[0].orders.every((o) => o.winner === null));
});

test("every reference bot is deterministic and never crashes the engine", () => {
  for (const bot of REFERENCE_BOTS) {
    const a = runDuel(bot, botTaktik, 2026);
    const b = runDuel(bot, botTaktik, 2026);
    assert.equal(a.hash, b.hash, bot.id);
  }
});

test("round-robin: 6 bots, league points 3/1/0, ranked", () => {
  const { ranked, duels } = runRoundRobinLeaderboard(REFERENCE_BOTS, [1000, 1037, 1074, 1111]);
  assert.equal(ranked.length, 6);
  assert.equal(duels, 15 * 4);
  for (const r of ranked) {
    assert.equal(r.played, 20);
    assert.equal(r.leaguePoints, r.wins * 3 + r.draws);
    assert.ok(r.averageScore > 0);
  }
  for (let i = 1; i < ranked.length; i++) {
    assert.ok(ranked[i - 1].leaguePoints >= ranked[i].leaguePoints);
  }
});

test("version comparison: same opponents and seeds, changed orders listed", () => {
  const result = compareBotVersions(botTaktik, botTaktikV2,
    [botSprint, botMarge, REFERENCE_BOTS[5]], [11, 222, 3333]);
  assert.equal(result.duelsEach, 9);
  assert.equal(result.diff, result.totalY - result.totalX);
  assert.ok(result.changedOrders.length > 0);
  for (const c of result.changedOrders) assert.equal(c.swing, c.profitY - c.profitX);
});

test("export/import round-trips and tampering is caught by the hash", () => {
  const log = runDuel(botTaktik, botSprint, 424242);
  const json = exportDuelLogJson(log);
  const back = importDuelLogJson(json);
  assert.equal(back.ok, true);
  assert.equal(back.log.hash, log.hash);
  const tampered = json.replace(`"scoreA": ${log.scoreA}`, `"scoreA": ${log.scoreA + 1}`);
  assert.equal(importDuelLogJson(tampered).ok, false);
  assert.equal(importDuelLogJson("not json").ok, false);
  assert.equal(importDuelLogJson("{}").ok, false);
});
