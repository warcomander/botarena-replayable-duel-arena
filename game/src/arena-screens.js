// BotArena screens: arena, replay, leaderboard, version compare, developer.
//
// Every screen is driven by the real sealed-bid engine — no hard-coded
// results anywhere. The cover duel is Taktik vs Scharf on seed 2026,
// stepped to the turning point of leg 1; the replay opens on the same
// duel's turning point so seed, hash and the decisive order agree.

import {
  runDuel,
  turningPoint,
  START_CAPACITY,
} from "./sealed-bid-duel-engine.js";
import {
  REFERENCE_BOTS,
  VERSIONED_BOTS,
  ALL_BOTS,
  botById,
} from "./reference-bots-and-versions.js";
import { runRoundRobinLeague } from "./round-robin-league.js";
import { compareBotVersions } from "./version-comparison.js";
import {
  exportDuelLogJson,
  importDuelLogJson,
} from "./duel-log-export-import.js";
import {
  BOT_INTERFACE_SOURCE,
  validateBot,
  registerBot,
} from "./bot-interface.js";

const app = document.getElementById("app");
const params = new URLSearchParams(location.search);

const state = {
  screen: params.get("shot") || "arena",
  botXId: params.get("x") || "taktik",
  botYId: params.get("y") || "scharf",
  seed: Number(params.get("seed") || 2026),
  step: null, // null = land on the turning point
  playing: false,
  timer: null,
  speed: 1,
  compareBaseId: "taktik",
  league: null,
  roster: [...ALL_BOTS],
  devStatus: "",
  devStatusKind: "",
  importedNote: "",
};

function currentDuel() {
  return runDuel(botById(state.botXId), botById(state.botYId), state.seed);
}

function resolveBot(id) {
  return state.roster.find((bot) => bot.id === id) ?? botById(id);
}

function setHead(duel) {
  document.getElementById("head-seed").textContent = duel.seed;
  document.getElementById("head-hash").textContent = duel.hash;
}

// A robot face per bot: colour is the bot's own, expression follows the
// score — ahead bots grin, behind bots flatten. Drawn, never an image.
function botFace(bot, mood) {
  const mouth =
    mood === "ahead"
      ? "M22 46 Q32 54 42 46"
      : mood === "behind"
        ? "M22 50 Q32 44 42 50"
        : "M23 48 H41";
  const eyeY = mood === "behind" ? 30 : 28;
  return `<svg class="bot-face" viewBox="0 0 64 64" aria-hidden="true">
    <line x1="32" y1="4" x2="32" y2="14" stroke="${bot.color}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="32" cy="5" r="4" fill="${bot.color}"/>
    <rect x="8" y="14" width="48" height="42" rx="13" fill="#1a2342" stroke="${bot.color}" stroke-width="3.5"/>
    <circle cx="23" cy="${eyeY}" r="4.5" fill="${bot.color}"/>
    <circle cx="41" cy="${eyeY}" r="4.5" fill="${bot.color}"/>
    <path d="${mouth}" fill="none" stroke="${bot.color}" stroke-width="3.5" stroke-linecap="round"/>
    <rect x="2" y="30" width="6" height="14" rx="3" fill="${bot.color}"/>
    <rect x="56" y="30" width="6" height="14" rx="3" fill="${bot.color}"/>
  </svg>`;
}

function botOptions(selectedId) {
  return state.roster
    .map(
      (bot) =>
        `<option value="${bot.id}" ${bot.id === selectedId ? "selected" : ""}>${bot.name} — ${bot.tagline}</option>`,
    )
    .join("");
}

function duelControls(extraButtons) {
  return `<div class="controls">
    <div><label>Bot X · seat A first</label>
      <select id="ctl-x">${botOptions(state.botXId)}</select></div>
    <div class="vs">VS</div>
    <div><label>Bot Y · seat B first</label>
      <select id="ctl-y">${botOptions(state.botYId)}</select></div>
    <div><label>Seed</label>
      <input id="ctl-seed" type="number" value="${state.seed}" style="width:86px"></div>
    <button class="btn primary" id="ctl-new">New duel</button>
    <button class="btn" id="ctl-random" title="Random seed">🎲</button>
    ${extraButtons}
  </div>`;
}

function wireDuelControls(onChange) {
  const apply = () => {
    state.botXId = document.getElementById("ctl-x").value;
    state.botYId = document.getElementById("ctl-y").value;
    state.seed = Number(document.getElementById("ctl-seed").value) || 0;
    state.step = null;
    stopPlaying();
    onChange();
  };
  document.getElementById("ctl-new").addEventListener("click", apply);
  document.getElementById("ctl-x").addEventListener("change", apply);
  document.getElementById("ctl-y").addEventListener("change", apply);
  document.getElementById("ctl-random").addEventListener("click", () => {
    state.seed = Math.floor(Math.random() * 900000) + 1000;
    state.step = null;
    stopPlaying();
    onChange();
  });
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

// Which step a screen opens on: the turning point, unless the user has
// already stepped somewhere themselves.
function openingStep(duel) {
  if (state.step !== null) return Math.min(state.step, duel.rows.length - 1);
  const turn = turningPoint(duel);
  return duel.rows.indexOf(turn.row);
}

function capacityTicks(left) {
  let ticks = "";
  for (let i = 0; i < START_CAPACITY; i += 1) {
    ticks += `<i class="${i < left ? "on" : ""}"></i>`;
  }
  return `<div class="cap-ticks">${ticks}</div>`;
}

function bidReveal(bot, bid, valid, reason, won, points, cost) {
  const value = bid === null ? "PASS" : bid;
  const note = won
    ? `wins · earns ${bid} − ${cost} = +${points} pts`
    : valid
      ? "valid, but not the lowest"
      : reason === "passed"
        ? "chose to pass"
        : reason;
  return `<div class="bid-reveal ${won ? "won" : ""}">
    <div class="bid-label">Sealed bid revealed</div>
    <div class="bid-value">${value}</div>
    <div class="bid-note">${note}</div>
  </div>`;
}

function orderMap(duel, currentRow) {
  const cells = (rows) =>
    rows
      .map((row) => {
        const cls =
          row.winnerBot === "X"
            ? "won-x"
            : row.winnerBot === "Y"
              ? "won-y"
              : row.leg === currentRow.leg && row.index <= currentRow.index
                ? "nobody"
                : "";
        const current =
          row.leg === currentRow.leg && row.index === currentRow.index
            ? "current"
            : "";
        const shown =
          row.leg < currentRow.leg ||
          (row.leg === currentRow.leg && row.index <= currentRow.index);
        return `<div class="cell ${shown ? cls : ""} ${current}" title="Leg ${row.leg} order ${row.index}: size ${row.size}, ceiling ${row.ceiling}">${row.size}</div>`;
      })
      .join("");
  return `<div class="panel map-panel">
    <div class="map-head">
      <h3>Order map — <span class="won-x-text">${duel.botX.name} (amber)</span> vs <span class="won-y-text">${duel.botY.name} (cyan)</span></h3>
      <div class="legend">cell = order size
        <span class="dot" style="background:var(--amber)"></span>${duel.botX.name}
        <span class="dot" style="background:var(--cyan)"></span>${duel.botY.name}
        <span class="dot" style="background:#2a2140"></span>nobody
      </div>
    </div>
    <div class="map-leg-label">Leg 1 · ${duel.botX.name} in seat A</div>
    <div class="order-map">${cells(duel.leg1)}</div>
    <div class="map-leg-label">Leg 2 · seats swapped, ${duel.botY.name} in seat A · capacity reset to 24</div>
    <div class="order-map">${cells(duel.leg2)}</div>
    ${momentumChart(duel, currentRow)}
  </div>`;
}

// Score-gap momentum: amber above the line is bot X ahead, cyan below
// is bot Y ahead. The dot is the order on screen.
function momentumChart(duel, currentRow) {
  const width = 1180;
  const height = 54;
  const gaps = duel.rows.map((r) => r.scoreX - r.scoreY);
  const max = Math.max(10, ...gaps.map((g) => Math.abs(g)));
  const x = (i) => (i / (duel.rows.length - 1)) * (width - 20) + 10;
  const y = (g) => height / 2 - (g / max) * (height / 2 - 6);
  const line = gaps.map((g, i) => `${x(i)},${y(g)}`).join(" ");
  const currentIndex = duel.rows.indexOf(currentRow);
  return `<div class="momentum">
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Score gap over the duel">
      <line x1="0" y1="${height / 2}" x2="${width}" y2="${height / 2}" stroke="#2a3560" stroke-width="1.5"/>
      <polyline points="${line}" fill="none" stroke="#9aa6cf" stroke-width="2.5"/>
      <circle cx="${x(currentIndex)}" cy="${y(gaps[currentIndex])}" r="6" fill="#fff"/>
    </svg>
  </div>`;
}

/* ---------------- Arena ---------------- */

function renderArena() {
  const duel = currentDuel();
  setHead(duel);
  const step = openingStep(duel);
  const row = duel.rows[step];
  const moodX = row.scoreX > row.scoreY ? "ahead" : row.scoreX < row.scoreY ? "behind" : "level";
  const moodY = row.scoreY > row.scoreX ? "ahead" : row.scoreY < row.scoreX ? "behind" : "level";
  const winnerName =
    row.winnerBot === "X" ? duel.botX.name : row.winnerBot === "Y" ? duel.botY.name : null;

  app.innerHTML = `
    ${duelControls(`
      <button class="btn" id="ctl-back" ${step === 0 ? "disabled" : ""}>⏮ Back</button>
      <button class="btn primary" id="ctl-play">${state.playing ? "⏸ Pause" : "▶ Play"}</button>
      <button class="btn" id="ctl-step" ${step >= duel.rows.length - 1 ? "disabled" : ""}>⏭ Step</button>
      <div><label>Speed</label><select id="ctl-speed">
        ${[0.5, 1, 2, 4].map((s) => `<option value="${s}" ${s === state.speed ? "selected" : ""}>${s}×</option>`).join("")}
      </select></div>`)}
    <div class="stage">
      <section class="bot-card seat-a">
        <div class="seat"><span>Bot X · seat ${row.leg === 1 ? "A" : "B"} · leg ${row.leg}</span><span>${row.leg === 1 ? "tie priority" : ""}</span></div>
        <div class="bot-head">${botFace(duel.botX, moodX)}
          <div><h2>${duel.botX.name}</h2><p>${duel.botX.tagline}</p></div></div>
        <div class="bot-score"><span class="points">${row.scoreX}</span>
          <span class="points-label">points so far<br>both legs</span></div>
        <div class="capacity">
          <div class="cap-head"><span>Capacity left this leg</span><strong>${row.capacityX} / ${START_CAPACITY}</strong></div>
          ${capacityTicks(row.capacityX)}
        </div>
        ${bidReveal(duel.botX, row.bidX, row.validX, row.reasonX, row.winnerBot === "X", row.points, row.cost)}
      </section>

      <section class="order-card">
        <div class="order-top"><span>Leg ${row.leg} / 2</span><span>Seed ${duel.seed}</span></div>
        <h2>ORDER ${row.index} <span class="of">/ 30</span></h2>
        <div class="size-pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= row.size ? "on" : ""}"></i>`).join("")}</div>
        <div class="order-nums">
          <div class="num"><label>Size</label><strong>${row.size}</strong></div>
          <div class="num"><label>Ceiling</label><strong>${row.ceiling}</strong></div>
          <div class="num"><label>Cost</label><strong>${row.cost}</strong></div>
        </div>
        <div class="winner-banner ${winnerName ? "" : "nobody"}">
          ${winnerName ? `${winnerName} takes order ${row.index} · +${row.points} pts` : `Nobody takes order ${row.index}`}
        </div>
        <p class="why">${row.why}.</p>
        <div class="duel-total">
          <span class="total-a">${row.scoreX}</span>
          <span class="total-label">duel<br>total</span>
          <span class="total-b">${row.scoreY}</span>
        </div>
      </section>

      <section class="bot-card seat-b">
        <div class="seat"><span>Bot Y · seat ${row.leg === 1 ? "B" : "A"} · leg ${row.leg}</span><span>${row.leg === 2 ? "tie priority" : ""}</span></div>
        <div class="bot-head">${botFace(duel.botY, moodY)}
          <div><h2>${duel.botY.name}</h2><p>${duel.botY.tagline}</p></div></div>
        <div class="bot-score"><span class="points">${row.scoreY}</span>
          <span class="points-label">points so far<br>both legs</span></div>
        <div class="capacity">
          <div class="cap-head"><span>Capacity left this leg</span><strong>${row.capacityY} / ${START_CAPACITY}</strong></div>
          ${capacityTicks(row.capacityY)}
        </div>
        ${bidReveal(duel.botY, row.bidY, row.validY, row.reasonY, row.winnerBot === "Y", row.points, row.cost)}
      </section>
    </div>
    ${orderMap(duel, row)}`;

  wireDuelControls(renderArena);
  document.getElementById("ctl-back").addEventListener("click", () => {
    state.step = Math.max(0, step - 1);
    renderArena();
  });
  document.getElementById("ctl-step").addEventListener("click", () => {
    state.step = Math.min(duel.rows.length - 1, step + 1);
    renderArena();
  });
  document.getElementById("ctl-speed").addEventListener("change", (event) => {
    state.speed = Number(event.target.value);
    if (state.playing) startPlaying(duel);
  });
  document.getElementById("ctl-play").addEventListener("click", () => {
    if (state.playing) {
      stopPlaying();
      renderArena();
    } else {
      if (step >= duel.rows.length - 1) state.step = 0;
      state.playing = true;
      startPlaying(duel);
      renderArena();
    }
  });
}

function startPlaying(duel) {
  if (state.timer) clearInterval(state.timer);
  state.timer = setInterval(() => {
    const step = openingStep(duel);
    if (step >= duel.rows.length - 1) {
      stopPlaying();
    } else {
      state.step = step + 1;
    }
    if (state.screen === "arena") renderArena();
  }, 900 / state.speed);
}

/* ---------------- Replay ---------------- */

function renderReplay() {
  const duel = currentDuel();
  setHead(duel);
  const step = openingStep(duel);
  const row = duel.rows[step];
  const turn = turningPoint(duel);
  const isTurning = row === turn.row;

  const legTable = (rows, leg) => `
    <div>
      <div class="map-leg-label">Leg ${leg} · ${leg === 1 ? duel.botX.name : duel.botY.name} in seat A</div>
      <table>
        <thead><tr><th>#</th><th>Size</th><th>Ceil</th>
          <th>${duel.botX.name}</th><th>${duel.botY.name}</th>
          <th>Winner</th><th>+Pts</th><th>Score</th></tr></thead>
        <tbody>
        ${rows.map((r) => `<tr class="${r === row ? "current" : ""}">
          <td>${r.index}</td><td>${r.size}</td><td>${r.ceiling}</td>
          <td>${r.bidX ?? "pass"}</td><td>${r.bidY ?? "pass"}</td>
          <td class="${r.winnerBot === "X" ? "won-x" : r.winnerBot === "Y" ? "won-y" : ""}">${r.winnerBot === "X" ? duel.botX.name : r.winnerBot === "Y" ? duel.botY.name : "nobody"}</td>
          <td>${r.points || "—"}</td><td>${r.scoreX}–${r.scoreY}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  app.innerHTML = `
    ${duelControls(`
      <button class="btn" id="ctl-back" ${step === 0 ? "disabled" : ""}>⏮ Back</button>
      <button class="btn primary" id="ctl-turn">⚡ Turning point</button>
      <button class="btn" id="ctl-step" ${step >= duel.rows.length - 1 ? "disabled" : ""}>⏭ Step</button>`)}
    <div class="replay-band">
      <div><label>Replay seed</label><div class="big">${duel.seed}</div></div>
      <div><label>Duel-log hash</label><div class="big">${duel.hash}</div></div>
      <div><label>Final score · both legs</label>
        <div class="big"><span class="final-x">${duel.botX.name} ${duel.scoreX}</span> – <span class="final-y">${duel.scoreY} ${duel.botY.name}</span></div></div>
    </div>
    <input class="replay-slider" id="replay-slider" type="range" min="0" max="${duel.rows.length - 1}" value="${step}" aria-label="Replay position, order by order">
    <div class="replay-grid">
      <section class="panel replay-why">
        <h2>Leg ${row.leg} · Order ${row.index} of 30</h2>
        <p class="why-text">${row.why}.</p>
        <div class="order-nums">
          <div class="num"><label>Size</label><strong>${row.size}</strong></div>
          <div class="num"><label>Ceiling</label><strong>${row.ceiling}</strong></div>
          <div class="num"><label>Cost</label><strong>${row.cost}</strong></div>
        </div>
        <p class="muted" style="margin-top:12px">
          Bids: <span class="won-x-text">${duel.botX.name} ${row.bidX ?? "pass"}</span> ·
          <span class="won-y-text">${duel.botY.name} ${row.bidY ?? "pass"}</span><br>
          Capacity after: ${duel.botX.name} ${row.capacityX}/${START_CAPACITY} ·
          ${duel.botY.name} ${row.capacityY}/${START_CAPACITY}<br>
          Score after: ${row.scoreX}–${row.scoreY}
        </p>
        ${isTurning ? `<div class="turning-note">⚡ <strong>Turning point of the duel</strong> — the score gap swung ${turn.swing} points on this order (${turn.gapBefore >= 0 ? "+" : ""}${turn.gapBefore} → ${turn.gapAfter >= 0 ? "+" : ""}${turn.gapAfter} for ${duel.botX.name}).</div>` : ""}
      </section>
      <section class="panel">
        <h3 style="margin-bottom:6px">Every order, both legs</h3>
        <div class="two-legs">${legTable(duel.leg1, 1)}${legTable(duel.leg2, 2)}</div>
      </section>
    </div>`;

  wireDuelControls(renderReplay);
  document.getElementById("ctl-back").addEventListener("click", () => {
    state.step = Math.max(0, step - 1);
    renderReplay();
  });
  document.getElementById("ctl-step").addEventListener("click", () => {
    state.step = Math.min(duel.rows.length - 1, step + 1);
    renderReplay();
  });
  document.getElementById("ctl-turn").addEventListener("click", () => {
    state.step = duel.rows.indexOf(turn.row);
    renderReplay();
  });
  document.getElementById("replay-slider").addEventListener("input", (event) => {
    state.step = Number(event.target.value);
    renderReplay();
  });
}

/* ---------------- Leaderboard ---------------- */

function renderLeaderboard() {
  if (!state.league) state.league = runRoundRobinLeague(REFERENCE_BOTS);
  const league = state.league;
  const duel = currentDuel();
  setHead(duel);
  const maxAvg = Math.max(...league.standings.map((s) => s.averageScore));

  const standingsRows = league.standings
    .map(
      (s, i) => `<tr>
        <td class="rank">${i + 1}</td>
        <td><span class="bot-name" style="color:${s.bot.color}">${s.bot.name}</span><br>
            <span class="bot-tag">${s.bot.tagline}</span></td>
        <td>${s.wins}W · ${s.draws}D · ${s.losses}L</td>
        <td class="pts">${s.points}</td>
        <td>${s.averageScore.toFixed(1)}
          <div class="scout-bar"><i style="width:${(s.averageScore / maxAvg) * 100}%"></i></div></td>
        <td>${Math.round(s.orderWinRate * 100)}%</td>
        <td>${Math.round(s.capacityUsedRate * 100)}%</td>
        <td>${s.typicalMargin ?? "—"}</td>
        <td>${Math.round(s.passRate * 100)}%</td>
      </tr>`,
    )
    .join("");

  const matrixHead = REFERENCE_BOTS.map((b) => `<th>${b.name.slice(0, 4)}</th>`).join("");
  const matrixRows = REFERENCE_BOTS.map((rowBot) => {
    const cells = REFERENCE_BOTS.map((colBot) => {
      if (rowBot.id === colBot.id) return `<td class="self">·</td>`;
      const pts = league.matrix.get(`${rowBot.id}|${colBot.id}`) ?? 0;
      const cls = pts >= 4 ? "good" : pts <= 1 ? "bad" : "";
      return `<td class="${cls}">${pts}</td>`;
    }).join("");
    return `<tr><th style="text-align:left">${rowBot.name}</th>${cells}</tr>`;
  }).join("");

  app.innerHTML = `
    <h2 class="screen-title">Leaderboard — round-robin league</h2>
    <p class="screen-sub">${REFERENCE_BOTS.length} bots · every pair duels twice, once in each seat order ·
      ${league.duelCount} duels · 3 points a win, 1 a draw. Scouting columns are computed from the same duels.</p>
    <div class="league-grid">
      <section class="panel">
        <table class="standings">
          <thead><tr><th>#</th><th>Bot</th><th>W·D·L</th><th>Pts</th>
            <th>Avg score</th><th>Orders won</th><th>Capacity used</th>
            <th>Typical margin</th><th>Pass rate</th></tr></thead>
          <tbody>${standingsRows}</tbody>
        </table>
      </section>
      <section class="panel">
        <h3>Points taken from each opponent</h3>
        <p class="muted" style="font-size:13px">Row bot's league points against the column bot, over both seat orders (max 6).</p>
        <table class="matrix">
          <thead><tr><th></th>${matrixHead}</tr></thead>
          <tbody>${matrixRows}</tbody>
        </table>
        <div class="turning-note">Scout's note: capacity is scarcer than orders — 24 units against
          30 orders a leg. Bots that price per capacity unit and refuse cheap big orders
          top this table; volume bidders win orders and lose duels.</div>
      </section>
    </div>`;
}

/* ---------------- Version compare ---------------- */

function renderCompare() {
  const base = botById(state.compareBaseId);
  const upgraded = botById(`${state.compareBaseId}-v2`);
  const opponents = REFERENCE_BOTS.filter((b) => b.id !== base.id).slice(0, 3);
  const report = compareBotVersions(base, upgraded, opponents);
  const duel = currentDuel();
  setHead(duel);
  const maxScore = Math.max(
    ...report.perOpponent.flatMap((p) => [p.scoreX, p.scoreY]),
  );

  const baseOptions = VERSIONED_BOTS.map((v) => {
    const b = botById(v.versionOf);
    return `<option value="${b.id}" ${b.id === base.id ? "selected" : ""}>${b.name} → ${v.name}</option>`;
  }).join("");

  const opponentRows = report.perOpponent
    .map(
      (p) => `<div class="diff-bar-row">
        <strong>vs ${p.opponent.name}</strong>
        <div class="diff-track">
          <div class="fill-x" style="width:${(p.scoreX / maxScore) * 100}%"></div>
          <div class="fill-y" style="width:${(p.scoreY / maxScore) * 100}%"></div>
        </div>
        <span>${p.scoreX} → <strong>${p.scoreY}</strong>
          <span class="${p.difference >= 0 ? "won-y-text" : ""}" style="${p.difference < 0 ? "color:var(--red);font-weight:700" : ""}">(${p.difference >= 0 ? "+" : ""}${p.difference})</span></span>
      </div>`,
    )
    .join("");

  const changedRows = report.changedOrders
    .slice(0, 8)
    .map(
      (c) => `<tr><td>vs ${c.opponent}</td><td>seed ${c.seed}</td>
        <td>leg ${c.leg} #${c.index}</td><td>size ${c.size} · ceil ${c.ceiling}</td>
        <td>${c.before}</td><td><strong>${c.after}</strong></td>
        <td>${c.swing >= 0 ? "+" : ""}${c.swing}</td></tr>`,
    )
    .join("");

  app.innerHTML = `
    <div class="controls">
      <div><label>Bot version X → Y</label>
        <select id="ctl-compare">${baseOptions}</select></div>
      <div class="muted" style="padding-bottom:9px">
        Same three opponents (${opponents.map((o) => o.name).join(", ")}), same seeds
        (${report.seeds.join(", ")}), both seat orders — ${report.duelCount} duels per version.
        Only the strategy changed.</div>
    </div>
    <div class="compare-grid">
      <section class="panel">
        <h2 class="screen-title">${base.name} → ${upgraded.name}</h2>
        <p class="screen-sub">${base.tagline} &nbsp;→&nbsp; ${upgraded.tagline}</p>
        <div class="diff-big ${report.difference >= 0 ? "positive" : "negative"}">
          ${report.totalX} → ${report.totalY}
          <span style="font-size:24px">(${report.difference >= 0 ? "+" : ""}${report.difference} points)</span>
        </div>
        <p class="muted"><span class="won-x-text">amber bar</span> = ${base.name} ·
          <span class="won-y-text">cyan bar</span> = ${upgraded.name}, per opponent over ${report.perOpponent[0].duels} duels each.</p>
        ${opponentRows}
        <p class="muted">${report.changedOrders.length} orders changed result between versions.
          The biggest swings are listed beside this panel — replay any seed to see them move by move.</p>
      </section>
      <section class="panel">
        <h3>Orders where the result changed — biggest swings</h3>
        <table>
          <thead><tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Shape</th>
            <th>${base.name}</th><th>${upgraded.name}</th><th>Swing</th></tr></thead>
          <tbody>${changedRows}</tbody>
        </table>
      </section>
    </div>
    <div class="dev-strip">
      <section class="panel">
        <h3>{ } Developer — the bot interface</h3>
        <pre class="code">${BOT_INTERFACE_SOURCE}</pre>
        <p class="muted" style="font-size:13px">A bot is a JavaScript function of the visible state.
          Full state fields and validation live on the Developer screen.</p>
      </section>
      <section class="panel">
        <h3>Duel-log export / import</h3>
        <p class="muted" style="font-size:13.5px">Export the duel on screen
          (${duel.botX.name} vs ${duel.botY.name}, seed ${duel.seed}, hash ${duel.hash})
          as JSON, or import a log — import replays the seed and refuses the log
          if the rebuilt hash differs.</p>
        <button class="btn primary" id="ctl-export">⬇ Export duel log JSON</button>
        <button class="btn" id="ctl-goto-dev">Open developer screen</button>
        <div class="status-line ok" id="export-status"></div>
      </section>
    </div>`;

  document.getElementById("ctl-compare").addEventListener("change", (event) => {
    state.compareBaseId = event.target.value;
    renderCompare();
  });
  document.getElementById("ctl-export").addEventListener("click", () => {
    downloadDuelLog(duel);
    document.getElementById("export-status").textContent =
      `Exported seed ${duel.seed} · hash ${duel.hash} · ${duel.rows.length} orders.`;
  });
  document.getElementById("ctl-goto-dev").addEventListener("click", () => {
    switchScreen("developer");
  });
}

function downloadDuelLog(duel) {
  const blob = new Blob([exportDuelLogJson(duel)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `botarena-duel-seed-${duel.seed}-${duel.hash}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/* ---------------- Developer ---------------- */

function renderDeveloper() {
  const duel = currentDuel();
  setHead(duel);
  app.innerHTML = `
    <h2 class="screen-title">Developer — add a bot, move duel logs</h2>
    <p class="screen-sub">A bot is a JavaScript function that receives the visible state and returns
      an integer bid or null to pass. Bots must be deterministic: same state, same bid.</p>
    <div class="compare-grid">
      <section class="panel">
        <h3>The bot interface</h3>
        <pre class="code">${BOT_INTERFACE_SOURCE}</pre>
        <table>
          <thead><tr><th>state field</th><th>meaning</th></tr></thead>
          <tbody>
            <tr><td>leg · seat</td><td>1 or 2 · "A" or "B" this leg (seat A wins equal bids)</td></tr>
            <tr><td>order</td><td>{ index 1–30, size 1–5, ceiling 8–28 }</td></tr>
            <tr><td>cost</td><td>3 × size — a valid bid is above this, at or below ceiling</td></tr>
            <tr><td>capacityLeft</td><td>own remaining capacity this leg (starts 24)</td></tr>
            <tr><td>ordersLeft</td><td>orders after this one in this leg</td></tr>
            <tr><td>ownScore · oppScore</td><td>running totals over both legs</td></tr>
            <tr><td>history</td><td>revealed bids of earlier orders this leg</td></tr>
          </tbody>
        </table>
        <h3 style="margin-top:14px">Try a bot now</h3>
        <p class="muted" style="font-size:13.5px">Paste a bot object literal. It is validated
          (shape + determinism) and, if clean, joins the arena roster for this session.</p>
        <textarea class="log-box" id="dev-bot-code">{
  id: "my-bot",
  name: "My Bot",
  tagline: "Prices per capacity unit",
  color: "#3ddc97",
  bid(state) {
    if (state.order.size > 3 && state.ordersLeft > 5) return null;
    return state.cost + 2 * state.order.size + 2;
  }
}</textarea>
        <button class="btn primary" id="ctl-add-bot" style="margin-top:8px">Validate &amp; add bot</button>
        <div class="status-line ${state.devStatusKind}" id="dev-status">${state.devStatus}</div>
      </section>
      <section class="panel">
        <h3>Duel-log export</h3>
        <p class="muted" style="font-size:13.5px">The duel on screen:
          ${duel.botX.name} vs ${duel.botY.name}, seed ${duel.seed}, hash ${duel.hash},
          final ${duel.scoreX}–${duel.scoreY}.</p>
        <button class="btn primary" id="ctl-export">⬇ Export duel log JSON</button>
        <button class="btn" id="ctl-copy-log">Copy to box below</button>
        <h3 style="margin-top:16px">Duel-log import (hash-verified)</h3>
        <p class="muted" style="font-size:13.5px">Import re-runs the duel from its seed with the
          named bots and accepts the log only if the rebuilt hash matches. Tampered logs are refused.</p>
        <textarea class="log-box" id="dev-import-box" placeholder="Paste an exported duel log JSON here"></textarea>
        <button class="btn primary" id="ctl-import" style="margin-top:8px">Import &amp; verify</button>
        <div class="status-line ${state.importedNote.startsWith("✓") ? "ok" : state.importedNote ? "err" : ""}">${state.importedNote}</div>
      </section>
    </div>`;

  document.getElementById("ctl-export").addEventListener("click", () => downloadDuelLog(duel));
  document.getElementById("ctl-copy-log").addEventListener("click", () => {
    document.getElementById("dev-import-box").value = exportDuelLogJson(duel);
  });
  document.getElementById("ctl-import").addEventListener("click", () => {
    const text = document.getElementById("dev-import-box").value;
    const result = importDuelLogJson(text, resolveBot);
    if (result.error) {
      state.importedNote = `✗ ${result.error}`;
    } else {
      state.botXId = result.duel.botX.id;
      state.botYId = result.duel.botY.id;
      state.seed = result.duel.seed;
      state.step = null;
      state.importedNote =
        `✓ Verified: seed ${result.duel.seed}, hash ${result.duel.hash}, ` +
        `${result.duel.botX.name} ${result.duel.scoreX}–${result.duel.scoreY} ${result.duel.botY.name}. ` +
        `Open Replay to step through it.`;
    }
    renderDeveloper();
  });
  document.getElementById("ctl-add-bot").addEventListener("click", () => {
    const code = document.getElementById("dev-bot-code").value;
    try {
      // Local, user-typed code in the user's own browser — the same trust
      // as opening devtools. Nothing is fetched or sent anywhere.
      const bot = Function(`"use strict"; return (${code});`)();
      const problems = validateBot(bot);
      if (problems.length) throw new Error(problems.join("; "));
      state.roster = registerBot(state.roster, {
        color: "#3ddc97",
        tagline: "Custom bot",
        ...bot,
      });
      state.devStatus = `✓ ${bot.name} added — pick it in the Arena bot menus.`;
      state.devStatusKind = "ok";
    } catch (error) {
      state.devStatus = `✗ ${error.message}`;
      state.devStatusKind = "err";
    }
    renderDeveloper();
  });
}

/* ---------------- shell ---------------- */

const renderers = {
  arena: renderArena,
  replay: renderReplay,
  leaderboard: renderLeaderboard,
  compare: renderCompare,
  developer: renderDeveloper,
};

function switchScreen(screen) {
  state.screen = screen;
  stopPlaying();
  document.querySelectorAll("#tabs button").forEach((button) => {
    button.classList.toggle("active", button.dataset.screen === screen);
  });
  renderers[screen]();
}

document.querySelectorAll("#tabs button").forEach((button) => {
  button.addEventListener("click", () => switchScreen(button.dataset.screen));
});

switchScreen(renderers[state.screen] ? state.screen : "arena");
