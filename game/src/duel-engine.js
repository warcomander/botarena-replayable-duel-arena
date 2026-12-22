// BotArena duel engine: the sealed-bid delivery-order rules, exactly as briefed.
//
// A duel is 30 delivery orders. Each order needs 1..5 capacity units and has a
// price ceiling of 8..28 points. Each bot starts every leg with 24 capacity
// units. On each order both bots hand in one hidden whole-number bid (or pass);
// a bid is valid only above the bot's cost (3 points per capacity unit), not
// above the ceiling, and only with enough capacity left. The lowest valid bid
// wins the order; on equal bids seat A has fixed priority. The winner spends
// the capacity and earns bid minus cost. The same 30 orders are played twice
// with the seats swapped; the higher total score wins, equal totals draw.
// An order with no valid bid goes to nobody.
//
// Everything here is deterministic: the same seed and the same two bots always
// produce exactly the same duel log, byte for byte.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A"; // fixed seat priority on equal bids, shown in the app

/** Deterministic 32-bit PRNG (mulberry32) so a seed always deals the same orders. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cyrb53 string hash: stable across runs and browsers, used for log hashes and seeded bots. */
export function hashString(text, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Short readable hash of a duel log, e.g. "a3f9c21e". */
export function hashDuelLog(log) {
  const canonical = canonicalDuelLog(log);
  const h = hashString(canonical, 0xba7e);
  return h.toString(16).padStart(12, "0").slice(0, 12);
}

/** The canonical text a duel-log hash is taken over: seed, bots, every bid and result. */
export function canonicalDuelLog(log) {
  const legs = log.legs.map((leg) =>
    leg.orders.map((o) =>
      [o.index, o.size, o.ceiling, o.bidA ?? "-", o.bidB ?? "-", o.winner ?? "-", o.profit].join(":")
    ).join(";")
  ).join("|");
  return ["botarena/v1", log.seed, log.botA, log.botB, legs, log.scoreA, log.scoreB].join("#");
}

/**
 * Deal the 30 orders for a seed. Sizes are 1..5 units; ceilings land in 8..28
 * and grow with size, so a big order can pay for its capacity while a small
 * order is a knife fight over a few points.
 */
export function createOrderSequence(seed) {
  const rng = mulberry32((seed >>> 0) ^ 0x9e3779b9);
  const orders = [];
  for (let index = 0; index < ORDERS_PER_DUEL; index++) {
    const size = 1 + Math.floor(rng() * 5);
    const cost = size * COST_PER_UNIT;
    const headroom = 3 + Math.floor(rng() * (size * 2 + 5)); // 3..(2*size+7) points above cost
    const ceiling = Math.min(28, Math.max(8, cost + headroom));
    orders.push({ index, size, ceiling, cost });
  }
  return orders;
}

/**
 * Judge one bid. Returns { valid, reason } where reason names the exact rule
 * that rejected it, so the replay can say why an order was won or lost.
 */
export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "bid is not a whole number" };
  if (capacityLeft < order.size) return { valid: false, reason: "not enough capacity left" };
  if (bid <= order.cost) return { valid: false, reason: `bid must be above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid above ceiling ${order.ceiling}` };
  return { valid: true, reason: "valid bid" };
}

/** The visible state a bot receives: the order, its own capacity and score, and public history. */
export function visibleStateForBot({ seed, leg, order, seat, capacityLeft, score, history }) {
  return {
    seed,
    leg,
    seat,
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_DUEL - order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    capacityLeft,
    score,
    history,
  };
}

/** Play one leg: seat A and seat B bid on the same 30 orders, both starting at 24 capacity. */
export function runLeg(botSeatA, botSeatB, orders, seed, leg) {
  const seats = [
    { seat: "A", bot: botSeatA, capacityLeft: START_CAPACITY, score: 0 },
    { seat: "B", bot: botSeatB, capacityLeft: START_CAPACITY, score: 0 },
  ];
  const history = { A: [], B: [] };
  const played = [];

  for (const order of orders) {
    const bids = seats.map((s) => {
      const state = visibleStateForBot({
        seed, leg, order, seat: s.seat,
        capacityLeft: s.capacityLeft, score: s.score, history: history[s.seat],
      });
      let bid = null;
      try { bid = s.bot.bid(state); } catch { bid = null; }
      return bid === undefined ? null : bid;
    });
    const verdicts = seats.map((s, i) => validateBid(bids[i], order, s.capacityLeft));

    let winner = null; // "A" | "B" | null
    if (verdicts[0].valid && verdicts[1].valid) {
      if (bids[0] < bids[1]) winner = "A";
      else if (bids[1] < bids[0]) winner = "B";
      else winner = TIE_PRIORITY_SEAT; // equal bids: fixed seat priority
    } else if (verdicts[0].valid) winner = "A";
    else if (verdicts[1].valid) winner = "B";

    let profit = 0;
    if (winner) {
      const w = winner === "A" ? 0 : 1;
      profit = bids[w] - order.cost;
      seats[w].capacityLeft -= order.size;
      seats[w].score += profit;
    }

    const record = {
      index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bidA: bids[0], bidB: bids[1],
      validA: verdicts[0].valid, validB: verdicts[1].valid,
      reasonA: verdicts[0].reason, reasonB: verdicts[1].reason,
      winner, profit,
      capacityA: seats[0].capacityLeft, capacityB: seats[1].capacityLeft,
      scoreA: seats[0].score, scoreB: seats[1].score,
    };
    record.why = explainOrderOutcome(record, botSeatA.name, botSeatB.name);
    played.push(record);
    history.A.push({ index: order.index, size: order.size, ceiling: order.ceiling, myBid: bids[0], oppBid: bids[1], winner });
    history.B.push({ index: order.index, size: order.size, ceiling: order.ceiling, myBid: bids[1], oppBid: bids[0], winner });
  }

  return {
    leg,
    seatA: botSeatA.id, seatB: botSeatB.id,
    orders: played,
    scoreA: seats[0].score, scoreB: seats[1].score,
    capacityA: seats[0].capacityLeft, capacityB: seats[1].capacityLeft,
  };
}

/** One plain sentence for the replay: why this order went the way it did. */
export function explainOrderOutcome(o, nameA, nameB) {
  const bidText = (bid, valid, reason) => (bid === null ? "passed" : valid ? `bid ${bid}` : `bid ${bid} (${reason})`);
  if (!o.winner) {
    return `No valid bid — ${nameA} ${bidText(o.bidA, o.validA, o.reasonA)}, ${nameB} ${bidText(o.bidB, o.validB, o.reasonB)}. The order goes to nobody.`;
  }
  const winnerName = o.winner === "A" ? nameA : nameB;
  const loserName = o.winner === "A" ? nameB : nameA;
  const winnerBid = o.winner === "A" ? o.bidA : o.bidB;
  const loserBid = o.winner === "A" ? o.bidB : o.bidA;
  const loserValid = o.winner === "A" ? o.validB : o.validA;
  const loserReason = o.winner === "A" ? o.reasonB : o.reasonA;
  if (loserValid && loserBid === winnerBid) {
    return `Equal bids at ${winnerBid}: seat ${TIE_PRIORITY_SEAT} has fixed priority, so ${winnerName} takes it and earns ${winnerBid} − ${o.cost} = ${o.profit}.`;
  }
  if (!loserValid) {
    return `${winnerName} bid ${winnerBid}; ${loserName} ${bidText(loserBid, loserValid, loserReason)}. ${winnerName} wins unopposed and earns ${winnerBid} − ${o.cost} = ${o.profit}.`;
  }
  return `${winnerName}'s ${winnerBid} undercuts ${loserName}'s ${loserBid}: lowest valid bid wins, earning ${winnerBid} − ${o.cost} = ${o.profit} for ${o.size} capacity.`;
}

/**
 * Run a full duel: the same 30 orders twice, seats swapped, capacity reset to
 * 24 for each leg. Returns the complete log plus its hash.
 */
export function runDuel(botA, botB, seed) {
  const orders = createOrderSequence(seed);
  const leg1 = runLeg(botA, botB, orders, seed, 1);
  const leg2 = runLeg(botB, botA, orders, seed, 2); // seats swapped
  // Totals are per bot, not per seat: botA is seat A in leg 1, seat B in leg 2.
  const scoreA = leg1.scoreA + leg2.scoreB;
  const scoreB = leg1.scoreB + leg2.scoreA;
  const log = {
    format: "botarena-duel/v1",
    seed,
    botA: botA.id, botB: botB.id,
    botAName: botA.name, botBName: botB.name,
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    legs: [leg1, leg2],
    scoreA, scoreB,
    winner: scoreA > scoreB ? botA.id : scoreB > scoreA ? botB.id : null,
  };
  log.hash = hashDuelLog(log);
  return log;
}

/** Flatten a duel log into 60 steps (leg 1 orders 1..30, then leg 2) for playback and replay. */
export function duelSteps(log) {
  const steps = [];
  for (const leg of log.legs) {
    for (const order of leg.orders) steps.push({ leg: leg.leg, seatA: leg.seatA, seatB: leg.seatB, order });
  }
  return steps;
}
