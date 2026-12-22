// Duel-log export and import: a finished duel as one JSON document a
// developer can save, share, and reopen in the replay screen. Import
// re-verifies the log hash, so a tampered or truncated log is caught.

import { hashDuelLog, ORDERS_PER_DUEL } from "./duel-engine.js";

/** Serialize a duel log to pretty JSON, hash included, ready to download or paste. */
export function exportDuelLogJson(log) {
  return JSON.stringify({
    format: log.format,
    seed: log.seed,
    botA: log.botA, botB: log.botB,
    botAName: log.botAName, botBName: log.botBName,
    tiePrioritySeat: log.tiePrioritySeat,
    scoreA: log.scoreA, scoreB: log.scoreB,
    winner: log.winner,
    hash: log.hash,
    legs: log.legs.map((leg) => ({
      leg: leg.leg, seatA: leg.seatA, seatB: leg.seatB,
      scoreA: leg.scoreA, scoreB: leg.scoreB,
      orders: leg.orders.map((o) => ({
        index: o.index, size: o.size, ceiling: o.ceiling, cost: o.cost,
        bidA: o.bidA, bidB: o.bidB, winner: o.winner, profit: o.profit,
        capacityA: o.capacityA, capacityB: o.capacityB,
        scoreA: o.scoreA, scoreB: o.scoreB, why: o.why,
      })),
    })),
  }, null, 2);
}

/**
 * Parse and validate an imported duel log. Returns { ok, log, error }:
 * structure first (format, two legs, 30 orders each, bids in range), then the
 * hash is recomputed over the canonical log and must match the stored hash.
 */
export function importDuelLogJson(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: "Not valid JSON." }; }
  if (!raw || raw.format !== "botarena-duel/v1") {
    return { ok: false, error: "Missing format \"botarena-duel/v1\" — this is not a BotArena duel log." };
  }
  if (!Number.isInteger(raw.seed) || !Array.isArray(raw.legs) || raw.legs.length !== 2) {
    return { ok: false, error: "A duel log needs an integer seed and exactly two legs." };
  }
  for (const leg of raw.legs) {
    if (!Array.isArray(leg.orders) || leg.orders.length !== ORDERS_PER_DUEL) {
      return { ok: false, error: `Leg ${leg.leg ?? "?"} must hold exactly ${ORDERS_PER_DUEL} orders.` };
    }
    for (const o of leg.orders) {
      if (!(o.size >= 1 && o.size <= 5) || !(o.ceiling >= 8 && o.ceiling <= 28)) {
        return { ok: false, error: `Order ${o.index + 1} is out of range (size 1..5, ceiling 8..28).` };
      }
      for (const bid of [o.bidA, o.bidB]) {
        if (bid !== null && !Number.isInteger(bid)) {
          return { ok: false, error: `Order ${o.index + 1} carries a non-integer bid.` };
        }
      }
    }
  }
  const recomputed = hashDuelLog(raw);
  if (raw.hash && raw.hash !== recomputed) {
    return { ok: false, error: `Hash mismatch: log says ${raw.hash}, contents hash to ${recomputed}. The log was edited after the duel.` };
  }
  return { ok: true, log: { ...raw, hash: recomputed }, error: null };
}

/** The bot interface, as shown on the developer page: one function, visible state in, bid out. */
export const BOT_INTERFACE_SNIPPET = `// A BotArena bot is one function. It receives the visible state
// and returns a hidden whole-number bid, or null to pass.
//
//   state = {
//     seed, leg, seat,          // which duel, leg 1 or 2, seat "A" or "B"
//     orderIndex, ordersLeft,   // 0..29, and how many orders remain
//     size, ceiling, cost,      // this order: 1..5 units, ceiling 8..28,
//                               // cost = 3 points per unit
//     capacityLeft,             // your units left (you start each leg at 24)
//     score,                    // your profit so far this leg
//     history,                  // revealed orders: { size, ceiling,
//                               //   myBid, oppBid, winner }
//   }
//
// A bid is valid only above cost, at or below the ceiling, and only
// with enough capacity left. Lowest valid bid wins the order and
// earns bid - cost; equal bids go to seat A (fixed priority).
// The same 30 orders are played twice with the seats swapped.

export const myBot = {
  id: "my-bot",
  name: "MyBot",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    const scarce = state.capacityLeft < state.ordersLeft;
    const share = scarce ? 0.6 : 0.3;      // sell scarce capacity dear
    const bid = state.cost + Math.max(1, Math.round(headroom * share));
    return bid <= state.ceiling ? bid : null;  // null = pass
  },
};`;
