// Version comparison: bot version X against bot version Y, fairly.
//
// Both versions face the same three opponents on the same seeds, seated
// both ways, so the only difference in the whole experiment is the
// strategy change itself. The report shows the score difference per
// opponent and lists every order whose result changed — the exact
// orders a developer replays to see what the new version bought.

import { runDuel } from "./sealed-bid-duel-engine.js";

export const COMPARISON_SEEDS = [2026, 777, 31337];

export function compareBotVersions(versionX, versionY, opponents, seeds = COMPARISON_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let duelsX = 0;
  let duelsY = 0;

  for (const opponent of opponents) {
    let scoreX = 0;
    let scoreY = 0;
    for (const seed of seeds) {
      for (let seatOrder = 0; seatOrder < 2; seatOrder += 1) {
        // Same seed, same seat order, same opponent: only the version moves.
        const duelX =
          seatOrder === 0
            ? runDuel(versionX, opponent, seed)
            : runDuel(opponent, versionX, seed);
        const duelY =
          seatOrder === 0
            ? runDuel(versionY, opponent, seed)
            : runDuel(opponent, versionY, seed);
        const pointsX = seatOrder === 0 ? duelX.scoreX : duelX.scoreY;
        const pointsY = seatOrder === 0 ? duelY.scoreX : duelY.scoreY;
        scoreX += pointsX;
        scoreY += pointsY;
        duelsX += 1;
        duelsY += 1;

        for (let r = 0; r < duelX.rows.length; r += 1) {
          const before = duelX.rows[r];
          const after = duelY.rows[r];
          const beforeOutcome =
            before.winnerId === versionX.id
              ? "won"
              : before.winnerId === null
                ? "nobody"
                : "lost";
          const afterOutcome =
            after.winnerId === versionY.id
              ? "won"
              : after.winnerId === null
                ? "nobody"
                : "lost";
          const beforePoints = beforeOutcome === "won" ? before.points : 0;
          const afterPoints = afterOutcome === "won" ? after.points : 0;
          if (beforeOutcome !== afterOutcome || beforePoints !== afterPoints) {
            changedOrders.push({
              opponent: opponent.name,
              seed,
              leg: before.leg,
              index: before.index,
              size: before.size,
              ceiling: before.ceiling,
              before: `${beforeOutcome} ${beforePoints > 0 ? `+${beforePoints}` : ""}`.trim(),
              after: `${afterOutcome} ${afterPoints > 0 ? `+${afterPoints}` : ""}`.trim(),
              swing: afterPoints - beforePoints,
            });
          }
        }
      }
    }
    totalX += scoreX;
    totalY += scoreY;
    perOpponent.push({
      opponent,
      scoreX,
      scoreY,
      difference: scoreY - scoreX,
      duels: seeds.length * 2,
    });
  }

  // Biggest gains first: what the new version bought, order by order.
  changedOrders.sort((a, b) => b.swing - a.swing);
  return {
    versionX,
    versionY,
    opponents,
    seeds,
    perOpponent,
    totalX,
    totalY,
    difference: totalY - totalX,
    duelCount: duelsX,
    changedOrders,
  };
}
