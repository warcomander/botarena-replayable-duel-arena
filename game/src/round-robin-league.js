// Round-robin league: every pair of built-in bots, both seat orders.
//
// Eight bots make 28 pairs; each pair duels twice (once seated each way)
// on its own seed, so seat priority can never quietly decide the table.
// League points are 3 for a win and 1 for a draw, exactly as briefed.
// The table also carries scouting numbers computed from the same duels:
// average score, orders won, capacity left unused, and the margin each
// bot typically bids — the profile a developer reads before a duel.

import { runDuel, START_CAPACITY } from "./sealed-bid-duel-engine.js";

// Deterministic league seeds: pair number spreads duels across seeds so
// no bot's table rests on one lucky order sequence.
export function leagueSeed(pairIndex, seatOrder) {
  return 4100 + pairIndex * 37 + seatOrder * 1013;
}

export function runRoundRobinLeague(bots) {
  const table = new Map(
    bots.map((bot) => [
      bot.id,
      {
        bot,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        scoreFor: 0,
        scoreAgainst: 0,
        ordersWon: 0,
        ordersPlayed: 0,
        capacityUnused: 0,
        bidMargins: [],
        bidsMade: 0,
        passes: 0,
      },
    ]),
  );
  const matrix = new Map(); // "xId|yId" -> points x took from y
  const duels = [];
  let pairIndex = 0;

  for (let i = 0; i < bots.length; i += 1) {
    for (let j = i + 1; j < bots.length; j += 1) {
      for (let seatOrder = 0; seatOrder < 2; seatOrder += 1) {
        const botX = seatOrder === 0 ? bots[i] : bots[j];
        const botY = seatOrder === 0 ? bots[j] : bots[i];
        const duel = runDuel(botX, botY, leagueSeed(pairIndex, seatOrder));
        duels.push(duel);
        const rowX = table.get(botX.id);
        const rowY = table.get(botY.id);
        rowX.played += 1;
        rowY.played += 1;
        rowX.scoreFor += duel.scoreX;
        rowX.scoreAgainst += duel.scoreY;
        rowY.scoreFor += duel.scoreY;
        rowY.scoreAgainst += duel.scoreX;
        let pointsX = 1;
        let pointsY = 1;
        if (duel.winner === "X") {
          rowX.wins += 1;
          rowY.losses += 1;
          pointsX = 3;
          pointsY = 0;
        } else if (duel.winner === "Y") {
          rowY.wins += 1;
          rowX.losses += 1;
          pointsX = 0;
          pointsY = 3;
        } else {
          rowX.draws += 1;
          rowY.draws += 1;
        }
        rowX.points += pointsX;
        rowY.points += pointsY;
        matrix.set(
          `${botX.id}|${botY.id}`,
          (matrix.get(`${botX.id}|${botY.id}`) ?? 0) + pointsX,
        );
        matrix.set(
          `${botY.id}|${botX.id}`,
          (matrix.get(`${botY.id}|${botX.id}`) ?? 0) + pointsY,
        );
        for (const row of duel.rows) {
          rowX.ordersPlayed += 1;
          rowY.ordersPlayed += 1;
          if (row.winnerBot === "X") rowX.ordersWon += 1;
          if (row.winnerBot === "Y") rowY.ordersWon += 1;
          if (row.bidX === null) rowX.passes += 1;
          else {
            rowX.bidsMade += 1;
            if (row.validX) rowX.bidMargins.push(row.bidX - row.cost);
          }
          if (row.bidY === null) rowY.passes += 1;
          else {
            rowY.bidsMade += 1;
            if (row.validY) rowY.bidMargins.push(row.bidY - row.cost);
          }
        }
        // Capacity left at the end of each leg is capacity that rotted.
        const leg1End = duel.leg1[duel.leg1.length - 1];
        const leg2End = duel.leg2[duel.leg2.length - 1];
        rowX.capacityUnused += leg1End.capacityX + leg2End.capacityX;
        rowY.capacityUnused += leg1End.capacityY + leg2End.capacityY;
      }
      pairIndex += 1;
    }
  }

  const standings = [...table.values()]
    .map((row) => {
      const sorted = [...row.bidMargins].sort((a, b) => a - b);
      return {
        ...row,
        averageScore: row.scoreFor / row.played,
        averageAgainst: row.scoreAgainst / row.played,
        orderWinRate: row.ordersWon / row.ordersPlayed,
        capacityUsedRate:
          1 - row.capacityUnused / (row.played * 2 * START_CAPACITY),
        typicalMargin: sorted.length
          ? sorted[Math.floor(sorted.length / 2)]
          : null,
        passRate: row.passes / row.ordersPlayed,
      };
    })
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.averageScore - a.averageScore ||
        a.bot.name.localeCompare(b.bot.name),
    );

  return { standings, matrix, duels, duelCount: duels.length };
}
