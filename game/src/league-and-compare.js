// League and version comparison: round-robin leaderboard over all built-in
// bots, and the A/B test a developer runs on two versions of their own bot
// against the same opponents on the same seeds.

import { runDuel } from "./duel-engine.js";

/**
 * Round-robin leaderboard: every pair of bots duels on each seed (a duel
 * already plays both seat orders, leg 1 and leg 2 swapped). League points are
 * 3 for a win, 1 for a draw. Returns ranked rows plus the head-to-head matrix.
 */
export function runRoundRobinLeaderboard(bots, seeds) {
  const rows = new Map(bots.map((b) => [b.id, {
    bot: b, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, totalScore: 0, totalConceded: 0, ordersWon: 0,
  }]));
  const matrix = {}; // matrix[aId][bId] = { wins, draws, losses, scoreFor, scoreAgainst }
  for (const a of bots) { matrix[a.id] = {}; for (const b of bots) matrix[a.id][b.id] = { wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 }; }

  let duels = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i], b = bots[j];
      for (const seed of seeds) {
        const log = runDuel(a, b, seed);
        duels++;
        const ra = rows.get(a.id), rb = rows.get(b.id);
        ra.played++; rb.played++;
        ra.totalScore += log.scoreA; ra.totalConceded += log.scoreB;
        rb.totalScore += log.scoreB; rb.totalConceded += log.scoreA;
        ra.ordersWon += countOrdersWon(log, a.id);
        rb.ordersWon += countOrdersWon(log, b.id);
        const ma = matrix[a.id][b.id], mb = matrix[b.id][a.id];
        ma.scoreFor += log.scoreA; ma.scoreAgainst += log.scoreB;
        mb.scoreFor += log.scoreB; mb.scoreAgainst += log.scoreA;
        if (log.winner === a.id) {
          ra.wins++; rb.losses++; ra.leaguePoints += 3;
          ma.wins++; mb.losses++;
        } else if (log.winner === b.id) {
          rb.wins++; ra.losses++; rb.leaguePoints += 3;
          mb.wins++; ma.losses++;
        } else {
          ra.draws++; rb.draws++; ra.leaguePoints += 1; rb.leaguePoints += 1;
          ma.draws++; mb.draws++;
        }
      }
    }
  }

  const ranked = [...rows.values()].map((r) => ({
    ...r,
    averageScore: r.played ? r.totalScore / r.played : 0,
    scoreDiff: r.totalScore - r.totalConceded,
  })).sort((x, y) =>
    y.leaguePoints - x.leaguePoints ||
    y.scoreDiff - x.scoreDiff ||
    y.averageScore - x.averageScore ||
    x.bot.name.localeCompare(y.bot.name));

  return { ranked, matrix, duels, seeds };
}

/** How many of the 60 orders a bot took across both legs of a duel. */
export function countOrdersWon(log, botId) {
  let n = 0;
  for (const leg of log.legs) {
    for (const o of leg.orders) {
      if (!o.winner) continue;
      const winnerId = o.winner === "A" ? leg.seatA : leg.seatB;
      if (winnerId === botId) n++;
    }
  }
  return n;
}

/**
 * Version comparison: version X and version Y each duel the same three
 * opponents on the same seeds. Reports the score difference per opponent and
 * the individual orders where the result changed between versions — the exact
 * orders a developer replays to see what their tuning did.
 */
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;

  for (const opponent of opponents) {
    let scoreX = 0, scoreY = 0, concededX = 0, concededY = 0;
    for (const seed of seeds) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      scoreX += logX.scoreA; concededX += logX.scoreB;
      scoreY += logY.scoreA; concededY += logY.scoreB;
      if (logX.winner === versionX.id) winsX++; else if (!logX.winner) drawsX++;
      if (logY.winner === versionY.id) winsY++; else if (!logY.winner) drawsY++;
      changedOrders.push(...diffDuelOrders(logX, logY, opponent));
    }
    totalX += scoreX; totalY += scoreY;
    perOpponent.push({
      opponent, scoreX, scoreY, concededX, concededY,
      diff: scoreY - scoreX,
      marginX: scoreX - concededX, marginY: scoreY - concededY,
    });
  }

  return {
    versionX, versionY, opponents, seeds,
    perOpponent, changedOrders,
    totalX, totalY, diff: totalY - totalX,
    winsX, winsY, drawsX, drawsY,
    duelsEach: opponents.length * seeds.length,
  };
}

/**
 * Order-by-order diff of two duels on the same seed and opponent: every order
 * whose winner or profit changed when the bot version changed.
 */
export function diffDuelOrders(logX, logY, opponent) {
  const changed = [];
  for (let legIndex = 0; legIndex < 2; legIndex++) {
    const legX = logX.legs[legIndex], legY = logY.legs[legIndex];
    for (let i = 0; i < legX.orders.length; i++) {
      const ox = legX.orders[i], oy = legY.orders[i];
      // The version bot sits in seat A in leg 1 and seat B in leg 2.
      const seat = legIndex === 0 ? "A" : "B";
      const bidX = seat === "A" ? ox.bidA : ox.bidB;
      const bidY = seat === "A" ? oy.bidA : oy.bidB;
      const wonX = ox.winner === seat, wonY = oy.winner === seat;
      const profitX = wonX ? ox.profit : 0, profitY = wonY ? oy.profit : 0;
      if (wonX !== wonY || profitX !== profitY || bidX !== bidY) {
        changed.push({
          seed: logX.seed, leg: legIndex + 1, index: ox.index,
          size: ox.size, ceiling: ox.ceiling, opponent: opponent.name,
          bidX, bidY, wonX, wonY, profitX, profitY,
          swing: profitY - profitX,
        });
      }
    }
  }
  return changed.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
}
