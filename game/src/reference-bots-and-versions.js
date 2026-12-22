// Reference bots and their version-2 successors.
//
// Eight deterministic strategies ship with the arena. Each is a pure
// function of the visible state (see bot-interface.js), so the same seed
// always replays the same duel. Five of them also ship a v2, which is
// what the version-comparison screen runs against identical opponents on
// identical seeds: same tasks, only the strategy changed.

function bidAtMargin(state, margin) {
  const bid = state.cost + margin;
  if (bid > state.order.ceiling) return null;
  if (state.capacityLeft < state.order.size) return null;
  return bid;
}

// How rich an order is: points of headroom per capacity unit spent.
function headroomPerUnit(state) {
  return (state.order.ceiling - state.cost) / state.order.size;
}

// Sprint bids the minimum legal price and wins on volume.
export const botSprint = {
  id: "sprint",
  name: "Sprint",
  tagline: "Bids low, wins volume",
  color: "#ffb020",
  bid(state) {
    return bidAtMargin(state, state.order.size + 1);
  },
};

// Sprint v2 keeps the volume but stops buying orders that eat capacity
// for a single point when the ceiling says the order was never rich.
export const botSprintV2 = {
  id: "sprint-v2",
  name: "Sprint v2",
  tagline: "Volume, minus the capacity traps",
  color: "#ffb020",
  versionOf: "sprint",
  bid(state) {
    if (state.order.size >= 4 && headroomPerUnit(state) < 1.6) return null;
    if (state.capacityLeft <= 6 && state.order.size >= 3) return null;
    return bidAtMargin(state, state.order.size + 2);
  },
};

// Marge only plays when the margin is fat, and bids near the ceiling.
export const botMarge = {
  id: "marge",
  name: "Marge",
  tagline: "Bids for margin, passes on crumbs",
  color: "#ff7ab6",
  bid(state) {
    const margin = state.order.ceiling - state.cost - 2;
    if (margin < 6) return null;
    return bidAtMargin(state, margin);
  },
};

// Marge v2 accepts a thinner margin on small orders, where capacity is
// cheap, and still holds out for fat margins on big ones.
export const botMargeV2 = {
  id: "marge-v2",
  name: "Marge v2",
  tagline: "Bids the ceiling, capacity is king",
  color: "#ff7ab6",
  versionOf: "marge",
  bid(state) {
    // v2 learned the arena's secret: capacity is scarcer than orders,
    // so it bids the ceiling itself on rich orders and only steps down
    // when the leg is ending and unused capacity would rot.
    let margin = state.order.ceiling - state.cost;
    if (state.ordersLeft <= 5) margin = Math.min(margin, 2 * state.order.size + 2);
    if (margin < 6 && state.ordersLeft > 5) return null;
    return bidAtMargin(state, margin);
  },
};

// Taktik paces its capacity across the orders left and prices by how
// rich the order is: cheap on rich orders it wants, dear on poor ones.
export const botTaktik = {
  id: "taktik",
  name: "Taktik",
  tagline: "Adapts to capacity and clock",
  color: "#8b7bff",
  bid(state) {
    const pace = state.capacityLeft / (state.ordersLeft + 1);
    let margin = Math.round(1.5 * state.order.size) + 2;
    if (pace < 0.7) margin += 2; // capacity scarce: charge more
    if (state.ordersLeft <= 4) margin = Math.max(1, margin - 3); // endgame
    return bidAtMargin(state, margin);
  },
};

// Taktik v2 reads the score gap too: behind late, it buys points at any
// legal price; ahead late, it protects capacity and lets orders go.
export const botTaktikV2 = {
  id: "taktik-v2",
  name: "Taktik v2",
  tagline: "Pacing, plus score-gap endgame",
  color: "#8b7bff",
  versionOf: "taktik",
  bid(state) {
    const gap = state.ownScore - state.oppScore;
    const pace = state.capacityLeft / (state.ordersLeft + 1);
    let margin = 2 * state.order.size + 2;
    if (headroomPerUnit(state) >= 4.5) margin += 1; // rich order: charge
    if (pace < 0.65) margin += 1;
    if (state.ordersLeft <= 6 && gap < 0) margin = Math.max(1, margin - 3);
    if (state.ordersLeft <= 6 && gap > 8 && state.order.size >= 4) return null;
    if (state.ordersLeft <= 3) margin = Math.max(1, margin - 2);
    return bidAtMargin(state, margin);
  },
};

// Zufall-fix is seeded pseudo-random: wild, but the same wild every time.
// The stream is derived from the visible state alone, never from a clock.
export const botZufallFix = {
  id: "zufall-fix",
  name: "Zufall-fix",
  tagline: "Seeded pseudo-random, replayable chaos",
  color: "#3ddc97",
  bid(state) {
    let hash = 2166136261;
    const text = `${state.leg}:${state.seat}:${state.order.index}:${state.order.size}:${state.order.ceiling}:${state.capacityLeft}`;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    const margin = 2 + (hash % 8);
    return bidAtMargin(state, margin);
  },
};

// Scharf learns the opponent's typical margin from revealed bids and
// undercuts it by one point.
export const botScharf = {
  id: "scharf",
  name: "Scharf",
  tagline: "Undercuts your habit",
  color: "#22c8e5",
  bid(state) {
    const oppMargins = [];
    for (const h of state.history) {
      const oppBid = state.seat === "A" ? h.bidB : h.bidA;
      if (oppBid !== null && oppBid !== undefined) {
        oppMargins.push(oppBid - h.size * 3);
      }
    }
    if (oppMargins.length < 3) return bidAtMargin(state, 5);
    oppMargins.sort((a, b) => a - b);
    const typical = oppMargins[Math.floor(oppMargins.length / 2)];
    return bidAtMargin(state, Math.max(1, typical - 1));
  },
};

// Scharf v2 learns faster (two samples) and stops undercutting orders
// whose size would drain the capacity it needs for the endgame.
export const botScharfV2 = {
  id: "scharf-v2",
  name: "Scharf v2",
  tagline: "Undercuts sooner, guards capacity",
  color: "#22c8e5",
  versionOf: "scharf",
  bid(state) {
    if (state.order.size >= 5 && state.capacityLeft <= 10) return null;
    const oppMargins = [];
    for (const h of state.history) {
      const oppBid = state.seat === "A" ? h.bidB : h.bidA;
      if (oppBid !== null && oppBid !== undefined) {
        oppMargins.push(oppBid - h.size * 3);
      }
    }
    if (oppMargins.length < 2) return bidAtMargin(state, 2 * state.order.size + 2);
    oppMargins.sort((a, b) => a - b);
    const typical = oppMargins[Math.floor(oppMargins.length / 2)];
    return bidAtMargin(state, Math.max(state.order.size + 1, typical - 1));
  },
};

// Reserve hoards capacity for small, rich orders and ignores the rest.
export const botReserve = {
  id: "reserve",
  name: "Reserve",
  tagline: "Hoards capacity for rich small orders",
  color: "#f2e14c",
  bid(state) {
    if (state.order.size > 2 && state.ordersLeft > 5) return null;
    if (headroomPerUnit(state) < 2.5 && state.ordersLeft > 5) return null;
    return bidAtMargin(state, 2 * state.order.size + 3);
  },
};

// Geduld is a patient sniper: five points of margin or no bid at all,
// relaxing only when the leg is nearly over and capacity would rot.
export const botGeduld = {
  id: "geduld",
  name: "Geduld",
  tagline: "Five points of margin or nothing",
  color: "#ff8a5c",
  bid(state) {
    const margin = state.ordersLeft <= 4 ? 2 : 7;
    return bidAtMargin(state, margin);
  },
};

// Geduld v2 snipes at four points on small orders and starts relaxing
// earlier, so less capacity dies unused at the end of a leg.
export const botGeduldV2 = {
  id: "geduld-v2",
  name: "Geduld v2",
  tagline: "Snipes sooner, wastes less capacity",
  color: "#ff8a5c",
  versionOf: "geduld",
  bid(state) {
    let margin = 2 * state.order.size + 3;
    if (state.ordersLeft <= 8) margin = Math.min(margin, state.order.size + 3);
    if (state.ordersLeft <= 4) margin = 1;
    return bidAtMargin(state, margin);
  },
};

// Blitz front-loads: minimum price while the leg is young, then charges
// for whatever capacity survived the opening rush.
export const botBlitz = {
  id: "blitz",
  name: "Blitz",
  tagline: "Front-loads the leg, then charges",
  color: "#e54c4c",
  bid(state) {
    const margin = state.order.index <= 15 ? state.order.size + 1 : 2 * state.order.size + 2;
    return bidAtMargin(state, margin);
  },
};

export const REFERENCE_BOTS = [
  botSprint,
  botMarge,
  botTaktik,
  botZufallFix,
  botScharf,
  botReserve,
  botGeduld,
  botBlitz,
];

export const VERSIONED_BOTS = [
  botSprintV2,
  botMargeV2,
  botTaktikV2,
  botScharfV2,
  botGeduldV2,
];

export const ALL_BOTS = [...REFERENCE_BOTS, ...VERSIONED_BOTS];

export function botById(id) {
  return ALL_BOTS.find((bot) => bot.id === id) ?? null;
}
