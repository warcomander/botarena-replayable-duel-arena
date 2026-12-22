// The built-in reference bots. A bot is a plain object with a bid(state)
// function: it receives the visible state (order size, ceiling, cost, its own
// capacity left, score, orders left, public history) and returns one hidden
// whole-number bid, or null to pass. Every bot here is deterministic: the same
// state always earns the same bid, so every duel replays exactly.

import { hashString } from "./duel-engine.js";

/** Clamp a desired bid into the valid window (above cost, at or below ceiling), or pass. */
export function clampBid(desired, state) {
  if (state.capacityLeft < state.size) return null;
  const bid = Math.round(desired);
  if (bid <= state.cost) return state.cost + 1 <= state.ceiling ? state.cost + 1 : null;
  if (bid > state.ceiling) return state.ceiling > state.cost ? state.ceiling : null;
  return bid;
}

/** Sprint: bids just above cost to win volume, spends capacity fast, thin profit per order. */
export const botSprint = {
  id: "sprint", name: "Sprint", version: "v1", color: "#ffb020",
  tagline: "Bids low, wins volume",
  describe: "Bids only ~32% of the headroom and skips orders that pay thinly per capacity unit, so it wins order after order without burning its 24 units on junk.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    if (state.ordersLeft > 6 && headroom / state.size < 2.4) return null; // thin pay per unit: not worth the capacity
    return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.32)), state);
  },
};

/** Marge: bids for margin, asking roughly 60% of the headroom between cost and ceiling. */
export const botMarge = {
  id: "marge", name: "Marge", version: "v1", color: "#22d3ee",
  tagline: "Bids for margin",
  describe: "Asks cost + 60% of the headroom to the ceiling. Loses the knife fights, banks real profit on every order it does win.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.6)), state);
  },
};

/** Taktik: adapts to remaining capacity and orders left; hoards early, spends late. */
export const botTaktik = {
  id: "taktik", name: "Taktik", version: "v1", color: "#a78bfa",
  tagline: "Adapts to capacity and clock",
  describe: "Prices each unit of capacity against the orders still to come: patient and dear while orders are plentiful, cheap and hungry when capacity would otherwise expire unused.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    const capacityPerOrder = state.capacityLeft / Math.max(1, state.ordersLeft);
    // Scarce capacity (under ~0.8 units per remaining order) is sold dear;
    // surplus capacity is spent before it expires.
    let share;
    if (capacityPerOrder < 0.7) share = 0.78;
    else if (capacityPerOrder < 1.1) share = 0.56;
    else if (capacityPerOrder < 1.6) share = 0.4;
    else share = 0.22;
    if (state.ordersLeft <= 5) share = Math.min(share, 0.12); // endgame: use it or lose it
    return clampBid(state.cost + Math.max(1, Math.round(headroom * share)), state);
  },
};

/** Zufall-fix: seeded pseudo-random bids; the same seed always throws the same numbers. */
export const botZufallFix = {
  id: "zufall-fix", name: "Zufall-fix", version: "v1", color: "#34d399",
  tagline: "Seeded pseudo-random",
  describe: "Draws its bid from a hash of seed, leg, order and seat, so its chaos is perfectly replayable. Unpredictable to face, exact to audit.",
  bid(state) {
    const roll = hashString(`zufall|${state.seed}|${state.leg}|${state.orderIndex}|${state.seat}`, 7) % 1000 / 1000;
    const headroom = state.ceiling - state.cost;
    if (roll < 0.08) return null; // occasionally sits one out
    return clampBid(state.cost + 1 + Math.floor(roll * Math.max(1, headroom)), state);
  },
};

/** Scharf: models the opponent from public history and undercuts their typical margin by one. */
export const botScharf = {
  id: "scharf", name: "Scharf", version: "v1", color: "#f472b6",
  tagline: "Undercuts your habit",
  describe: "Learns the opponent's typical profit margin from the orders already revealed, then bids one point under it. Ruthless against predictable bots.",
  bid(state) {
    const seen = state.history.filter((h) => h.oppBid !== null && h.oppBid !== undefined);
    const headroom = state.ceiling - state.cost;
    if (seen.length < 3) {
      return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.45)), state);
    }
    const margins = seen.map((h) => h.oppBid - h.size * 3).sort((a, b) => a - b);
    const typical = margins[Math.floor(margins.length * 0.65)];
    let bid = state.cost + Math.max(2, typical - 1);
    // Never sell scarce capacity at the opponent's price: floor the bid when units run low.
    if (state.capacityLeft < state.ordersLeft * 0.8) bid = Math.max(bid, state.cost + Math.round(headroom * 0.5));
    return clampBid(bid, state);
  },
};

/** Reserve: refuses small orders, saves all 24 units for the fattest ceilings. */
export const botReserve = {
  id: "reserve", name: "Reserve", version: "v1", color: "#facc15",
  tagline: "Waits for fat orders",
  describe: "Passes anything with thin headroom and only opens its capacity for orders that pay properly. Starves early, feasts late — if the fat orders come.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    const perUnit = headroom / state.size;
    if (state.ordersLeft > 6 && perUnit < 2.2) return null;
    if (state.ordersLeft > 3 && perUnit < 1.4) return null;
    return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.45)), state);
  },
};

/** The six reference bots that ship with the app and fill the leaderboard. */
export const REFERENCE_BOTS = [botSprint, botMarge, botTaktik, botZufallFix, botScharf, botReserve];

export function botById(id) {
  return REFERENCE_BOTS.find((b) => b.id === id) || botTaktik;
}

// ---- Bot versions for the version-comparison screen -------------------------
// Same strategy family, tuned constants: exactly what a developer iterates on.

/** Taktik v2: spends capacity earlier and prices scarce units even dearer. */
export const botTaktikV2 = {
  ...botTaktik, id: "taktik-v2", name: "Taktik", version: "v2",
  describe: "Taktik retuned to be more patient: dearer at every capacity level, endgame clear-out only in the last three orders.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    const capacityPerOrder = state.capacityLeft / Math.max(1, state.ordersLeft);
    let share;
    if (capacityPerOrder < 0.7) share = 0.9;
    else if (capacityPerOrder < 1.1) share = 0.65;
    else if (capacityPerOrder < 1.6) share = 0.48;
    else share = 0.3;
    if (state.ordersLeft <= 3) share = Math.min(share, 0.12);
    return clampBid(state.cost + Math.max(1, Math.round(headroom * share)), state);
  },
};

/** Marge v2: asks 50% of headroom instead of 60% — trades margin for win rate. */
export const botMargeV2 = {
  ...botMarge, id: "marge-v2", name: "Marge", version: "v2",
  describe: "Marge retuned from 60% to 50% of headroom: wins more orders, banks a little less on each.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.5)), state);
  },
};

/** Sprint v2: bids 26% of headroom and accepts thinner orders — more volume, less margin. */
export const botSprintV2 = {
  ...botSprint, id: "sprint-v2", name: "Sprint", version: "v2",
  describe: "Sprint retuned from 32% to 26% of headroom with a lower thin-order cutoff: wins even more orders, banks less on each.",
  bid(state) {
    const headroom = state.ceiling - state.cost;
    if (state.ordersLeft > 6 && headroom / state.size < 2.0) return null;
    return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.26)), state);
  },
};

/** Scharf v2: undercuts the opponent's 40th-percentile margin instead of the median. */
export const botScharfV2 = {
  ...botScharf, id: "scharf-v2", name: "Scharf", version: "v2",
  describe: "Scharf retuned to undercut a lower percentile of the opponent's margins: wins more duels of habit, earns less per win.",
  bid(state) {
    const seen = state.history.filter((h) => h.oppBid !== null && h.oppBid !== undefined);
    if (seen.length < 3) {
      const headroom = state.ceiling - state.cost;
      return clampBid(state.cost + Math.max(1, Math.round(headroom * 0.35)), state);
    }
    const margins = seen.map((h) => h.oppBid - h.size * 3).sort((a, b) => a - b);
    const typical = margins[Math.floor(margins.length * 0.4)];
    return clampBid(state.cost + Math.max(1, typical - 1), state);
  },
};

/** Every bot version the comparison screen can pick, v1 and v2 side by side. */
export const BOT_VERSIONS = [
  botTaktik, botTaktikV2,
  botMarge, botMargeV2,
  botSprint, botSprintV2,
  botScharf, botScharfV2,
  botZufallFix, botReserve,
];

export function botVersionById(id) {
  return BOT_VERSIONS.find((b) => b.id === id) || botTaktik;
}
