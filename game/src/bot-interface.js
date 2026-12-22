// The bot interface — how a developer plugs a strategy into BotArena.
//
// A bot is a plain object with a bid function:
//
//   export const myBot = {
//     id: "my-bot",            // stable, unique, used in logs and seeds
//     name: "My Bot",          // shown on screen
//     tagline: "What it does", // one short line
//     bid(state) {             // return an integer bid, or null to pass
//       return state.cost + 2;
//     },
//   };
//
// state (everything visible to the bot, nothing hidden):
//   leg            1 or 2 (seats swap in leg 2)
//   seat           "A" or "B" this leg (seat A wins equal bids)
//   order          { index 1-30, size 1-5, ceiling 8-28 }
//   cost           3 * size — a valid bid must be above this
//   capacityLeft   own remaining capacity this leg (starts at 24)
//   ordersLeft     orders after this one in this leg
//   ownScore       own running total over both legs
//   oppScore       opponent running total over both legs
//   history        revealed bids of earlier orders this leg
//
// A bid is valid only if cost < bid <= ceiling and capacityLeft >= size.
// The lowest valid bid wins the order and earns bid - cost. Bots must be
// deterministic: same state, same bid, or replays stop proving anything.

export const BOT_INTERFACE_SOURCE = `export const myBot = {
  id: "my-bot",
  name: "My Bot",
  tagline: "Bids cost + 2 on small orders, passes on big ones",
  bid(state) {
    if (state.order.size > 3) return null;      // pass
    return state.cost + 2;                      // integer bid
  },
};`;

// Checks a candidate bot before it is allowed into the arena. Returns a
// list of problems; an empty list means the bot may play.
export function validateBot(bot) {
  const problems = [];
  if (!bot || typeof bot !== "object") return ["bot is not an object"];
  if (!bot.id || typeof bot.id !== "string") problems.push("missing string id");
  if (!bot.name || typeof bot.name !== "string") problems.push("missing string name");
  if (typeof bot.bid !== "function") {
    problems.push("missing bid(state) function");
    return problems;
  }
  const probe = {
    leg: 1,
    seat: "A",
    order: { index: 1, size: 2, ceiling: 16 },
    cost: 6,
    capacityLeft: 24,
    ordersLeft: 29,
    ownScore: 0,
    oppScore: 0,
    history: [],
  };
  try {
    const first = bot.bid(structuredClone(probe));
    const second = bot.bid(structuredClone(probe));
    if (first !== second) {
      problems.push("bid(state) is not deterministic on identical state");
    }
    if (first !== null && !Number.isInteger(first)) {
      problems.push("bid(state) must return an integer or null to pass");
    }
  } catch (error) {
    problems.push(`bid(state) threw: ${error.message}`);
  }
  return problems;
}

// Registers a validated bot into a roster, refusing duplicates so duel
// logs and league tables always name exactly one strategy per id.
export function registerBot(roster, bot) {
  const problems = validateBot(bot);
  if (problems.length) {
    throw new Error(`cannot register bot: ${problems.join("; ")}`);
  }
  if (roster.some((existing) => existing.id === bot.id)) {
    throw new Error(`cannot register bot: id "${bot.id}" is already taken`);
  }
  return [...roster, bot];
}
