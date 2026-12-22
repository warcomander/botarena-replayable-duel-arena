// Duel-log export and import: a finished duel as one JSON document.
//
// Export writes the seed, both bot ids, the order sequence and every
// revealed bid with its outcome, plus the log hash. Import does not
// trust the file: it re-runs the duel from the seed with the named bots
// and accepts the log only if the rebuilt hash matches the stored one.
// A tampered or truncated log is refused with the reason, never shown
// as a replay.

import { runDuel, duelLogHash } from "./sealed-bid-duel-engine.js";

export function exportDuelLogJson(duel) {
  return JSON.stringify(
    {
      format: "botarena-duel-log/v1",
      seed: duel.seed,
      botX: duel.botX.id,
      botY: duel.botY.id,
      scoreX: duel.scoreX,
      scoreY: duel.scoreY,
      hash: duel.hash,
      orders: duel.orders.map((o) => ({ size: o.size, ceiling: o.ceiling })),
      rows: duel.rows.map((r) => ({
        leg: r.leg,
        index: r.index,
        size: r.size,
        ceiling: r.ceiling,
        bidX: r.bidX,
        bidY: r.bidY,
        winner: r.winnerBot,
        points: r.points,
        scoreX: r.scoreX,
        scoreY: r.scoreY,
        why: r.why,
      })),
    },
    null,
    2,
  );
}

// Parses and verifies an exported log. resolveBot(id) must return the
// bot object for an id or null. Returns { duel } on success or
// { error } with a human-readable refusal.
export function importDuelLogJson(text, resolveBot) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "not valid JSON — paste a full exported duel log" };
  }
  if (parsed.format !== "botarena-duel-log/v1") {
    return { error: `unknown format "${parsed.format ?? "(missing)"}"` };
  }
  if (!Number.isInteger(parsed.seed)) {
    return { error: "log has no integer seed" };
  }
  const botX = resolveBot(parsed.botX);
  const botY = resolveBot(parsed.botY);
  if (!botX) return { error: `unknown bot "${parsed.botX}" in this arena` };
  if (!botY) return { error: `unknown bot "${parsed.botY}" in this arena` };

  const rebuilt = runDuel(botX, botY, parsed.seed);
  if (rebuilt.hash !== parsed.hash) {
    return {
      error:
        `hash mismatch: log claims ${parsed.hash}, replaying seed ` +
        `${parsed.seed} rebuilds ${rebuilt.hash} — log refused`,
    };
  }
  if (duelLogHash(rebuilt.log) !== parsed.hash) {
    return { error: "rebuilt log does not hash to the stored value" };
  }
  return { duel: rebuilt };
}
