// Sealed-bid duel engine — the exact discipline from the brief.
//
// A duel is 30 delivery orders (size 1-5 capacity units, price ceiling
// 8-28 points) played twice with the seats swapped. Each bot starts each
// leg with 24 capacity units. On every order both bots submit one hidden
// integer bid or pass. A bid is valid only if it is above the bot's cost
// (3 points per capacity unit), not above the ceiling, and the bot still
// has the capacity. The lowest valid bid wins; equal bids go to seat A
// (fixed priority, shown on screen). The winner spends the capacity and
// earns its own bid minus its cost. No valid bid: the order goes to
// nobody. Higher total over both legs wins the duel; equal totals draw.
//
// Everything is deterministic: the order sequence comes from the seed
// alone, bots are pure functions of the visible state, and the duel log
// carries a short hash so a replay can prove it is the same duel.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A";

// Small fast seeded PRNG (mulberry32). Same seed, same stream, everywhere.
export function seededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders for a seed. Size 1-5, ceiling 8-28, exactly as briefed.
// Some orders are deliberately unwinnable (a size-5 order costs 15, so a
// ceiling of 8 leaves no bid above cost) — those go to nobody.
export function ordersForSeed(seed) {
  const random = seededRandom(seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i += 1) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(random() * 5),
      ceiling: 8 + Math.floor(random() * 21),
    });
  }
  return orders;
}

export function orderCost(order) {
  return order.size * COST_PER_UNIT;
}

// Why a bid counts or not, in words a replay screen can show verbatim.
export function judgeBid(bid, order, capacityLeft) {
  const cost = orderCost(order);
  if (bid === null || bid === undefined) {
    return { valid: false, reason: "passed" };
  }
  if (!Number.isInteger(bid)) {
    return { valid: false, reason: `bid ${bid} is not an integer` };
  }
  if (bid <= cost) {
    return { valid: false, reason: `bid ${bid} is not above cost ${cost}` };
  }
  if (bid > order.ceiling) {
    return { valid: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  }
  if (capacityLeft < order.size) {
    return {
      valid: false,
      reason: `needs ${order.size} capacity, only ${capacityLeft} left`,
    };
  }
  return { valid: true, reason: "valid" };
}

// One leg: both bots bid on the same 30 orders from their seats.
// seatA / seatB are bot objects { id, name, bid(state) }.
function playLeg(seatA, seatB, orders, leg, carryScore) {
  let capacityA = START_CAPACITY;
  let capacityB = START_CAPACITY;
  let scoreA = carryScore.a;
  let scoreB = carryScore.b;
  const history = [];
  const rows = [];

  for (const order of orders) {
    const cost = orderCost(order);
    const ordersLeft = ORDERS_PER_DUEL - order.index;
    const visible = (seat, capacityLeft, ownScore, oppScore) => ({
      leg,
      seat,
      order: { index: order.index, size: order.size, ceiling: order.ceiling },
      cost,
      capacityLeft,
      ordersLeft,
      ownScore,
      oppScore,
      // Revealed bids from earlier orders this leg are public information.
      history: history.map((h) => ({ ...h })),
    });

    const bidA = seatA.bid(visible("A", capacityA, scoreA, scoreB));
    const bidB = seatB.bid(visible("B", capacityB, scoreB, scoreA));
    const judgedA = judgeBid(bidA, order, capacityA);
    const judgedB = judgeBid(bidB, order, capacityB);

    let winnerSeat = null;
    let points = 0;
    let why;
    if (judgedA.valid && judgedB.valid) {
      if (bidA < bidB) {
        winnerSeat = "A";
        why = `${seatA.name} bid lower (${bidA} vs ${bidB}) and takes it`;
      } else if (bidB < bidA) {
        winnerSeat = "B";
        why = `${seatB.name} bid lower (${bidB} vs ${bidA}) and takes it`;
      } else {
        winnerSeat = TIE_PRIORITY_SEAT;
        const winner = winnerSeat === "A" ? seatA : seatB;
        why = `equal bids at ${bidA}: seat ${TIE_PRIORITY_SEAT} has fixed priority, so ${winner.name} takes it`;
      }
    } else if (judgedA.valid) {
      winnerSeat = "A";
      why = `only ${seatA.name} made a valid bid (${judgedB.reason === "passed" ? `${seatB.name} passed` : `${seatB.name}: ${judgedB.reason}`})`;
    } else if (judgedB.valid) {
      winnerSeat = "B";
      why = `only ${seatB.name} made a valid bid (${judgedA.reason === "passed" ? `${seatA.name} passed` : `${seatA.name}: ${judgedA.reason}`})`;
    } else {
      why = `no valid bid (${seatA.name}: ${judgedA.reason}; ${seatB.name}: ${judgedB.reason}) — order goes to nobody`;
    }

    if (winnerSeat === "A") {
      points = bidA - cost;
      capacityA -= order.size;
      scoreA += points;
      why += ` and earns ${bidA} − ${cost} = ${points}`;
    } else if (winnerSeat === "B") {
      points = bidB - cost;
      capacityB -= order.size;
      scoreB += points;
      why += ` and earns ${bidB} − ${cost} = ${points}`;
    }

    const row = {
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bidA: bidA ?? null,
      bidB: bidB ?? null,
      validA: judgedA.valid,
      validB: judgedB.valid,
      reasonA: judgedA.reason,
      reasonB: judgedB.reason,
      winnerSeat,
      winnerId: winnerSeat === "A" ? seatA.id : winnerSeat === "B" ? seatB.id : null,
      points,
      capacityA,
      capacityB,
      scoreA,
      scoreB,
      why,
    };
    rows.push(row);
    history.push({
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      bidA: row.bidA,
      bidB: row.bidB,
      winnerSeat,
    });
  }
  return { rows, scoreA, scoreB, capacityA, capacityB };
}

// FNV-1a over the canonical log text: short, stable, readable on screen.
export function duelLogHash(log) {
  const text = JSON.stringify(log);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // A second pass with a different offset keeps 12 hex digits meaningful.
  let hash2 = 0x1000193;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    hash2 ^= text.charCodeAt(i) + 0x9e37;
    hash2 = Math.imul(hash2, 0x85ebca6b) >>> 0;
  }
  return (
    hash.toString(16).padStart(8, "0") + hash2.toString(16).padStart(8, "0")
  ).slice(0, 12);
}

// The full duel: leg 1 as seated, leg 2 with seats swapped, same orders,
// capacity reset to 24 for both. Returns everything every screen needs.
export function runDuel(botX, botY, seed) {
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(botX, botY, orders, 1, { a: 0, b: 0 });
  // Leg 2: seats swapped, so botY sits in seat A. Scores carry over by bot.
  const leg2raw = playLeg(botY, botX, orders, 2, {
    a: leg1.scoreB,
    b: leg1.scoreA,
  });
  // Re-express leg 2 rows in botX/botY terms so screens never swap twice.
  const leg2rows = leg2raw.rows.map((row) => ({
    ...row,
    bidX: row.bidB,
    bidY: row.bidA,
    validX: row.validB,
    validY: row.validA,
    reasonX: row.reasonB,
    reasonY: row.reasonA,
    winnerBot:
      row.winnerSeat === null ? null : row.winnerSeat === "B" ? "X" : "Y",
    capacityX: row.capacityB,
    capacityY: row.capacityA,
    scoreX: row.scoreB,
    scoreY: row.scoreA,
  }));
  const leg1rows = leg1.rows.map((row) => ({
    ...row,
    bidX: row.bidA,
    bidY: row.bidB,
    validX: row.validA,
    validY: row.validB,
    reasonX: row.reasonA,
    reasonY: row.reasonB,
    winnerBot:
      row.winnerSeat === null ? null : row.winnerSeat === "A" ? "X" : "Y",
    capacityX: row.capacityA,
    capacityY: row.capacityB,
    scoreX: row.scoreA,
    scoreY: row.scoreB,
  }));

  const scoreX = leg2raw.scoreB;
  const scoreY = leg2raw.scoreA;
  const rows = [...leg1rows, ...leg2rows];
  const log = {
    format: "botarena-duel-log/v1",
    seed,
    botX: botX.id,
    botY: botY.id,
    orders: orders.map((o) => [o.size, o.ceiling]),
    rows: rows.map((r) => [
      r.leg, r.index, r.bidX, r.bidY, r.winnerBot, r.points, r.scoreX, r.scoreY,
    ]),
    scoreX,
    scoreY,
  };
  return {
    seed,
    botX,
    botY,
    orders,
    rows,
    leg1: leg1rows,
    leg2: leg2rows,
    scoreX,
    scoreY,
    winner: scoreX > scoreY ? "X" : scoreY > scoreX ? "Y" : "draw",
    margin: Math.abs(scoreX - scoreY),
    log,
    hash: duelLogHash(log),
  };
}

// The order where the duel turned: largest swing in the score gap, the
// moment a replay should land on first.
export function turningPoint(duel) {
  let best = null;
  let previousGap = 0;
  for (const row of duel.rows) {
    const gap = row.scoreX - row.scoreY;
    const swing = Math.abs(gap - previousGap);
    if (!best || swing > best.swing) {
      best = { row, swing, gapBefore: previousGap, gapAfter: gap };
    }
    previousGap = gap;
  }
  return best;
}
