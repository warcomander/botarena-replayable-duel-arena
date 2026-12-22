// BotArena app: five screens over one deterministic duel engine.
// Arena (live duel with play/pause/step), Replay (any seed, order by order,
// with the reason each order was won or lost), Leaderboard (round-robin of
// the built-in bots), Version compare (two versions, same opponents, same
// seeds, changed orders listed), Developer (bot interface + JSON log IO).

import { runDuel, duelSteps, START_CAPACITY } from "./duel-engine.js";
import { REFERENCE_BOTS, BOT_VERSIONS, botById, botVersionById } from "./reference-bots.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "./league-and-compare.js";
import { exportDuelLogJson, importDuelLogJson, BOT_INTERFACE_SNIPPET } from "./duel-log-io.js";

const $ = (id) => document.getElementById(id);
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString("en-US");

/** A chunky robot mascot in the bot's colour, drawn as inline SVG. */
export function robotSvg(color, size = 58) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <line x1="50" y1="8" x2="50" y2="22" stroke="${color}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="50" cy="8" r="6" fill="${color}"/>
    <rect x="18" y="22" width="64" height="52" rx="14" fill="#0d1530" stroke="${color}" stroke-width="5"/>
    <circle cx="38" cy="44" r="7" fill="${color}"/>
    <circle cx="62" cy="44" r="7" fill="${color}"/>
    <rect x="36" y="60" width="28" height="6" rx="3" fill="${color}"/>
    <rect x="6" y="40" width="10" height="24" rx="5" fill="${color}"/>
    <rect x="84" y="40" width="10" height="24" rx="5" fill="${color}"/>
    <rect x="34" y="78" width="32" height="12" rx="6" fill="${color}" opacity="0.75"/>
  </svg>`;
}

function fillSelect(select, bots, selectedId, withVersion = false) {
  select.innerHTML = bots.map((b) =>
    `<option value="${b.id}"${b.id === selectedId ? " selected" : ""}>${b.name}${withVersion ? " " + b.version : ""} — ${b.tagline}</option>`
  ).join("");
}

// ---------------------------------------------------------------- screens
for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => showScreen(tab.dataset.screen));
}
export function showScreen(name) {
  for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("active", tab.dataset.screen === name);
  for (const section of document.querySelectorAll(".screen")) {
    section.classList.toggle("active", section.id === `screen-${name}`);
  }
}

// ---------------------------------------------------------------- arena
const arena = { log: null, step: 0, timer: null };

export function startArenaDuel(botAId, botBId, seed, step = 0) {
  arena.log = runDuel(botById(botAId), botById(botBId), seed);
  arena.step = Math.max(0, Math.min(60, step));
  stopArenaPlayback();
  renderArena();
}

/** Totals per bot (not per seat) after `step` revealed orders. */
export function totalsAtStep(log, step) {
  let scoreA = 0, scoreB = 0;
  const steps = duelSteps(log);
  for (let i = 0; i < step; i++) {
    const { order, seatA } = steps[i];
    if (!order.winner) continue;
    const winnerIsBotA = (order.winner === "A") === (seatA === log.botA);
    if (winnerIsBotA) scoreA += order.profit; else scoreB += order.profit;
  }
  return { scoreA, scoreB };
}

function botPanelHtml(bot, seatLabel, score, capacity, bid, bidState, bidNote, isWinner) {
  const pct = Math.round((capacity / START_CAPACITY) * 100);
  return `
    <div class="seat" style="color:${bot.color}">${seatLabel}</div>
    <div class="bot-head">${robotSvg(bot.color)}
      <div><div class="bot-name">${bot.name}</div><div class="bot-tag">${bot.tagline}</div></div>
    </div>
    <div class="big-score" style="color:${bot.color}">${score}</div>
    <div class="score-label">POINTS SO FAR (BOTH LEGS)</div>
    <div class="capacity">
      <div class="cap-head"><span>CAPACITY LEFT THIS LEG</span><strong>${capacity} / ${START_CAPACITY}</strong></div>
      <div class="cap-bar"><div class="cap-fill" style="width:${pct}%;background:${bot.color}"></div></div>
    </div>
    <div class="bid-chip ${bidState}">
      <small>SEALED BID REVEALED</small>
      <strong>${bid === null ? "PASS" : bid}</strong>
      <div class="bid-note">${bidNote}</div>
    </div>`;
}

export function renderArena() {
  const log = arena.log;
  if (!log) return;
  const botA = botById(log.botA), botB = botById(log.botB);
  const steps = duelSteps(log);
  const current = arena.step > 0 ? steps[arena.step - 1] : null;
  const next = arena.step < 60 ? steps[arena.step] : null;
  const shown = current || next;
  const { scoreA, scoreB } = totalsAtStep(log, arena.step);

  $("chip-seed").textContent = log.seed;
  $("chip-hash").textContent = log.hash;

  // Capacity and bids belong to the leg on stage; before the first reveal both
  // bots sit at full capacity with bids still sealed.
  const leg = shown.leg;
  const order = shown.order;
  const aIsSeatA = shown.seatA === log.botA;
  const capA = current ? (aIsSeatA ? order.capacityA : order.capacityB) : START_CAPACITY;
  const capB = current ? (aIsSeatA ? order.capacityB : order.capacityA) : START_CAPACITY;
  const bidA = current ? (aIsSeatA ? order.bidA : order.bidB) : null;
  const bidB = current ? (aIsSeatA ? order.bidB : order.bidA) : null;
  const winnerBot = current && order.winner
    ? ((order.winner === "A") === aIsSeatA ? botA : botB) : null;
  const bidNote = (bot, bid) => {
    if (!current) return "sealed until the reveal";
    if (bid === null) return "sat this order out";
    if (winnerBot === bot) return `wins · earns ${bid} − ${order.cost} = ${order.profit}`;
    const valid = bot === botA ? (aIsSeatA ? order.validA : order.validB) : (aIsSeatA ? order.validB : order.validA);
    return valid ? "valid, but not the lowest" : "invalid bid";
  };
  const bidState = (bot) => !current ? "" : winnerBot === bot ? "won" : "lost";

  $("panel-a").innerHTML = botPanelHtml(botA, `SEAT ${aIsSeatA ? "A" : "B"} · LEG ${leg}`, scoreA, capA, bidA, bidState(botA), bidNote(botA, bidA), winnerBot === botA);
  $("panel-b").innerHTML = botPanelHtml(botB, `SEAT ${aIsSeatA ? "B" : "A"} · LEG ${leg}`, scoreB, capB, bidB, bidState(botB), bidNote(botB, bidB), winnerBot === botB);
  $("panel-a").classList.toggle("winner", winnerBot === botA);
  $("panel-b").classList.toggle("winner", winnerBot === botB);

  const finished = arena.step >= 60;
  const banner = finished
    ? (log.winner ? `🏆 ${log.winner === log.botA ? botA.name : botB.name} wins the duel ${log.scoreA} – ${log.scoreB}` : `🤝 Draw ${log.scoreA} – ${log.scoreB}`)
    : current
      ? (winnerBot ? `${winnerBot.name} takes order ${order.index + 1} · +${order.profit} pts` : `Order ${order.index + 1} goes to nobody`)
      : "Bids are sealed — press Play or Step";
  $("order-card").innerHTML = `
    <div class="leg-line"><span>LEG <strong>${leg} / 2</strong>${leg === 2 ? " · SEATS SWAPPED" : ""}</span>
      <span>SEED <strong>${log.seed}</strong></span></div>
    <div class="order-title">ORDER ${order.index + 1} <span style="color:var(--muted)">/ 30</span></div>
    <div class="size-pips" aria-label="size ${order.size}">${"▰".repeat(order.size)}${"▱".repeat(5 - order.size)}</div>
    <div class="order-facts">
      <div class="fact"><small>SIZE</small><strong>${order.size}</strong></div>
      <div class="fact"><small>CEILING</small><strong>${order.ceiling}</strong></div>
      <div class="fact"><small>COST</small><strong>${order.cost}</strong></div>
    </div>
    <div class="winner-banner${winnerBot || finished ? "" : " draw"}">${banner}</div>
    <p class="why-line">${current ? order.why : "Both bots see the size, the ceiling and their own capacity. Lowest valid bid above cost wins; equal bids go to seat A."}</p>
    <div class="duel-total">
      <span class="total-num" style="color:${botA.color}">${scoreA}</span>
      <span class="total-label">DUEL<br>TOTAL</span>
      <span class="total-num" style="color:${botB.color}">${scoreB}</span>
    </div>`;

  // Order map: two rows of 30, coloured by the bot that took each order.
  $("strip-title").textContent = `Order map — ${botA.name} (amber) vs ${botB.name} (cyan)`;
  $("order-strip").innerHTML = steps.map((s, i) => {
    if (i >= arena.step) return `<div class="strip-cell" title="Leg ${s.leg} order ${s.order.index + 1}">${s.order.size}</div>`;
    const o = s.order;
    const cls = !o.winner ? "none" : ((o.winner === "A") === (s.seatA === log.botA) ? "a" : "b");
    return `<div class="strip-cell ${cls}${i === arena.step - 1 ? " now" : ""}" title="Leg ${s.leg} order ${o.index + 1}: ${o.why}">${o.profit || "·"}</div>`;
  }).join("");
  $("score-chart").innerHTML = scoreChartSvg(log, arena.step, botA, botB);
  $("arena-play").textContent = arena.timer ? "⏸ Pause" : finished ? "↺ Replay duel" : "▶ Play";
}

/** Running-total lines for both bots across the 60 orders. */
export function scoreChartSvg(log, step, botA, botB) {
  const W = 1200, H = 92, pad = 8;
  const points = (which) => {
    let total = 0;
    const pts = [`${pad},${H - pad}`];
    const steps = duelSteps(log);
    const max = Math.max(log.scoreA, log.scoreB, 10);
    for (let i = 0; i < step; i++) {
      const { order, seatA } = steps[i];
      if (order.winner && ((order.winner === "A") === (seatA === log.botA)) === (which === "A")) total += order.profit;
      const x = pad + ((i + 1) / 60) * (W - pad * 2);
      const y = H - pad - (total / max) * (H - pad * 2);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Running score">
    <line x1="${W / 2}" y1="4" x2="${W / 2}" y2="${H - 4}" stroke="#2b3a6b" stroke-dasharray="5 5"/>
    <polyline points="${points("A")}" fill="none" stroke="${botA.color}" stroke-width="4" stroke-linejoin="round"/>
    <polyline points="${points("B")}" fill="none" stroke="${botB.color}" stroke-width="4" stroke-linejoin="round"/>
  </svg>`;
}

function stopArenaPlayback() {
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
}
$("arena-play").addEventListener("click", () => {
  if (arena.timer) { stopArenaPlayback(); renderArena(); return; }
  if (arena.step >= 60) arena.step = 0;
  arena.timer = setInterval(() => {
    arena.step++;
    if (arena.step >= 60) stopArenaPlayback();
    renderArena();
  }, Number($("arena-speed").value));
  renderArena();
});
$("arena-step").addEventListener("click", () => { stopArenaPlayback(); arena.step = Math.min(60, arena.step + 1); renderArena(); });
$("arena-back").addEventListener("click", () => { stopArenaPlayback(); arena.step = Math.max(0, arena.step - 1); renderArena(); });
$("arena-new").addEventListener("click", () =>
  startArenaDuel($("arena-bot-a").value, $("arena-bot-b").value, Number($("arena-seed").value) || 0));
$("arena-random").addEventListener("click", () => {
  const seed = Math.floor(Math.random() * 900000) + 1000;
  $("arena-seed").value = seed;
  startArenaDuel($("arena-bot-a").value, $("arena-bot-b").value, seed);
});

// ---------------------------------------------------------------- replay
const replay = { log: null, step: 0 };

export function openReplay(log, step = 0) {
  replay.log = log;
  replay.step = Math.max(0, Math.min(60, step));
  renderReplay();
}

export function renderReplay() {
  const log = replay.log;
  if (!log) return;
  const botA = botById(log.botA), botB = botById(log.botB);
  const steps = duelSteps(log);
  const current = replay.step > 0 ? steps[replay.step - 1] : steps[0];
  const order = current.order;
  const aIsSeatA = current.seatA === log.botA;
  const winnerName = !order.winner ? "nobody"
    : ((order.winner === "A") === aIsSeatA ? botA.name : botB.name);

  $("chip-seed").textContent = log.seed;
  $("chip-hash").textContent = log.hash;
  $("replay-seed-big").textContent = log.seed;
  $("replay-hash-big").textContent = log.hash;
  $("replay-final").innerHTML =
    `<span style="color:${botA.color}">${botA.name} ${log.scoreA}</span> – <span style="color:${botB.color}">${log.scoreB} ${botB.name}</span>`;
  $("replay-slider").value = replay.step;

  $("replay-why").innerHTML = `
    <h2>Leg ${current.leg} · Order ${order.index + 1} of 30</h2>
    <p class="why-big">${replay.step === 0
      ? "Step forward to walk the duel order by order. Every order explains itself."
      : order.why}</p>
    <div class="why-facts">
      <div class="fact"><small>SIZE</small><strong>${order.size}</strong></div>
      <div class="fact"><small>CEILING</small><strong>${order.ceiling}</strong></div>
      <div class="fact"><small>COST</small><strong>${order.cost}</strong></div>
      <div class="fact"><small>WINNER</small><strong style="font-size:30px">${replay.step === 0 ? "—" : winnerName}</strong></div>
    </div>
    <p style="color:var(--muted);font-size:16px;line-height:1.55">
      Bids: ${botA.name} <strong>${aIsSeatA ? (order.bidA ?? "pass") : (order.bidB ?? "pass")}</strong> ·
      ${botB.name} <strong>${aIsSeatA ? (order.bidB ?? "pass") : (order.bidA ?? "pass")}</strong>.
      Capacity after: ${botA.name} ${aIsSeatA ? order.capacityA : order.capacityB}/${START_CAPACITY},
      ${botB.name} ${aIsSeatA ? order.capacityB : order.capacityA}/${START_CAPACITY}.
      Reopen seed <strong>${log.seed}</strong> any time — the log hash <strong>${log.hash}</strong> proves it is the same duel.</p>`;

  $("replay-table").innerHTML = `
    <tr><th>Leg</th><th>#</th><th>Size</th><th>Ceil</th><th>${botA.name} bid</th><th>${botB.name} bid</th><th>Winner</th><th>+Pts</th><th>Score</th></tr>` +
    steps.map((s, i) => {
      const o = s.order;
      const aSeat = s.seatA === log.botA;
      const winner = !o.winner ? "—" : ((o.winner === "A") === aSeat ? botA.name : botB.name);
      const t = totalsAtStep(log, i + 1);
      return `<tr class="${i === replay.step - 1 ? "now" : ""}">
        <td>${s.leg}</td><td>${o.index + 1}</td><td>${o.size}</td><td>${o.ceiling}</td>
        <td>${aSeat ? (o.bidA ?? "pass") : (o.bidB ?? "pass")}</td>
        <td>${aSeat ? (o.bidB ?? "pass") : (o.bidA ?? "pass")}</td>
        <td>${winner}</td><td>${o.profit || "—"}</td><td>${t.scoreA}–${t.scoreB}</td></tr>`;
    }).join("");
}
$("replay-open").addEventListener("click", () =>
  openReplay(runDuel(botById($("replay-bot-a").value), botById($("replay-bot-b").value), Number($("replay-seed").value) || 0)));
$("replay-step").addEventListener("click", () => { replay.step = Math.min(60, replay.step + 1); renderReplay(); });
$("replay-back").addEventListener("click", () => { replay.step = Math.max(0, replay.step - 1); renderReplay(); });
$("replay-slider").addEventListener("input", (e) => { replay.step = Number(e.target.value); renderReplay(); });

// ---------------------------------------------------------------- leaderboard
export function renderLeaderboard() {
  const base = Number($("league-seed").value) || 0;
  const count = Number($("league-seeds").value);
  const seeds = Array.from({ length: count }, (_, i) => base + i * 37);
  const { ranked, matrix, duels } = runRoundRobinLeaderboard(REFERENCE_BOTS, seeds);
  $("league-note").textContent =
    `${duels} duels · every pair on ${count} seeds, both seat orders per duel · seeds ${seeds[0]}…${seeds[seeds.length - 1]}`;
  $("league-table").innerHTML = `
    <tr><th>#</th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg score</th><th>Diff</th></tr>` +
    ranked.map((r, i) => `<tr class="${i === 0 ? "champion" : ""}">
      <td>${i === 0 ? "🏆" : i + 1}</td>
      <td><span class="bot-dot" style="background:${r.bot.color}"></span>${r.bot.name}</td>
      <td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td><strong>${r.leaguePoints}</strong></td><td>${fmt(r.averageScore)}</td>
      <td>${r.scoreDiff > 0 ? "+" : ""}${r.scoreDiff}</td></tr>`).join("");
  $("league-matrix").innerHTML = `
    <tr><th></th>${REFERENCE_BOTS.map((b) => `<th>${b.name.slice(0, 4)}</th>`).join("")}</tr>` +
    REFERENCE_BOTS.map((a) => `<tr><td><span class="bot-dot" style="background:${a.color}"></span>${a.name}</td>` +
      REFERENCE_BOTS.map((b) => {
        if (a.id === b.id) return "<td>·</td>";
        const m = matrix[a.id][b.id];
        return `<td title="${m.wins}W ${m.draws}D ${m.losses}L">${m.wins * 3 + m.draws}</td>`;
      }).join("") + "</tr>").join("");
  $("league-bots").innerHTML = REFERENCE_BOTS.map((b) => `
    <div class="bot-mini"><strong style="color:${b.color}">${b.name}</strong> — ${b.tagline}
      <p>${b.describe}</p></div>`).join("");
}
$("league-run").addEventListener("click", renderLeaderboard);

// ---------------------------------------------------------------- compare
export function renderCompare() {
  const versionX = botVersionById($("compare-x").value);
  const versionY = botVersionById($("compare-y").value);
  const seeds = $("compare-seeds").value.split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite);
  const opponents = [botById("sprint"), botById("marge"), botById("reserve")]
    .filter((b) => b.id !== versionX.id && b.id !== versionY.id);
  while (opponents.length < 3) opponents.push(botById("taktik"));
  const result = compareBotVersions(versionX, versionY, opponents.slice(0, 3), seeds.length ? seeds : [11]);
  const total = Math.max(1, result.totalX + result.totalY);
  const sign = result.diff > 0 ? "+" : "";
  $("compare-summary").innerHTML = `
    <div class="compare-hero">
      <div class="card"><small>${versionX.name} ${versionX.version} · BEFORE</small>
        <div class="hero-num" style="color:var(--violet)">${result.totalX}</div>
        <div class="hero-sub">${result.winsX} wins / ${result.duelsEach} duels</div></div>
      <div class="card"><small>DIFFERENCE (Y − X)</small>
        <div class="hero-num" style="color:${result.diff >= 0 ? "var(--green)" : "var(--red)"}">${sign}${result.diff}</div>
        <div class="diff-bar"><div class="x" style="width:${(result.totalX / total) * 100}%"></div><div class="y" style="width:${(result.totalY / total) * 100}%"></div></div>
        <div class="hero-sub">${result.changedOrders.length} orders changed result</div></div>
      <div class="card"><small>${versionY.name} ${versionY.version} · AFTER</small>
        <div class="hero-num" style="color:var(--green)">${result.totalY}</div>
        <div class="hero-sub">${result.winsY} wins / ${result.duelsEach} duels</div></div>
    </div>`;
  $("compare-table").innerHTML = `
    <tr><th>Opponent</th><th>${versionX.version} score</th><th>${versionY.version} score</th><th>Diff</th><th>${versionX.version} margin</th><th>${versionY.version} margin</th></tr>` +
    result.perOpponent.map((p) => `<tr>
      <td><span class="bot-dot" style="background:${p.opponent.color}"></span>${p.opponent.name}</td>
      <td>${p.scoreX}</td><td>${p.scoreY}</td>
      <td><strong style="color:${p.diff >= 0 ? "var(--green)" : "var(--red)"}">${p.diff > 0 ? "+" : ""}${p.diff}</strong></td>
      <td>${p.marginX > 0 ? "+" : ""}${p.marginX}</td><td>${p.marginY > 0 ? "+" : ""}${p.marginY}</td></tr>`).join("");
  $("compare-changed").innerHTML = `
    <tr><th>Seed</th><th>Leg·#</th><th>Vs</th><th>Size/Ceil</th><th>${versionX.version} bid→pts</th><th>${versionY.version} bid→pts</th><th>Swing</th></tr>` +
    result.changedOrders.slice(0, 40).map((c) => `<tr>
      <td>${c.seed}</td><td>${c.leg}·${c.index + 1}</td><td>${c.opponent}</td><td>${c.size}/${c.ceiling}</td>
      <td>${c.bidX ?? "pass"} → ${c.profitX}</td><td>${c.bidY ?? "pass"} → ${c.profitY}</td>
      <td><strong style="color:${c.swing >= 0 ? "var(--green)" : "var(--red)"}">${c.swing > 0 ? "+" : ""}${c.swing}</strong></td></tr>`).join("");
}
$("compare-run").addEventListener("click", renderCompare);

// ---------------------------------------------------------------- developer
$("dev-snippet").textContent = BOT_INTERFACE_SNIPPET;
$("dev-export").addEventListener("click", () => {
  $("dev-json").value = exportDuelLogJson(arena.log);
  setDevStatus(`Exported seed ${arena.log.seed} · hash ${arena.log.hash}`, true);
});
$("dev-download").addEventListener("click", () => {
  const blob = new Blob([exportDuelLogJson(arena.log)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-duel-seed-${arena.log.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$("dev-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (file) $("dev-json").value = await file.text();
});
$("dev-import").addEventListener("click", () => {
  const result = importDuelLogJson($("dev-json").value);
  if (!result.ok) { setDevStatus(result.error, false); return; }
  setDevStatus(`Log verified · seed ${result.log.seed} · hash ${result.log.hash} · opened in replay.`, true);
  openReplay(result.log, 60);
  showScreen("replay");
});
function setDevStatus(text, ok) {
  const el = $("dev-status");
  el.textContent = text;
  el.className = ok ? "ok" : "bad";
}

// ---------------------------------------------------------------- boot
fillSelect($("arena-bot-a"), REFERENCE_BOTS, "taktik");
fillSelect($("arena-bot-b"), REFERENCE_BOTS, "scharf");
fillSelect($("replay-bot-a"), REFERENCE_BOTS, "taktik");
fillSelect($("replay-bot-b"), REFERENCE_BOTS, "scharf");
fillSelect($("compare-x"), BOT_VERSIONS, "taktik", true);
fillSelect($("compare-y"), BOT_VERSIONS, "taktik-v2", true);

// Screenshot presets (?shot=arena|replay|leaderboard|compare) and deep links
// (?screen=replay&seed=123&step=21) land on a real, engine-driven state.
const params = new URLSearchParams(location.search);
const shot = params.get("shot");
const seedParam = Number(params.get("seed")) || 2026;
$("arena-seed").value = seedParam;
$("replay-seed").value = seedParam;
startArenaDuel("taktik", "scharf", seedParam, shot === "arena" ? 10 : 0);
openReplay(runDuel(botById("taktik"), botById("scharf"), seedParam), shot === "replay" ? 40 : 0);
renderLeaderboard();
renderCompare();
if (shot) showScreen(shot);
else if (params.get("screen")) showScreen(params.get("screen"));
if (params.get("step")) { arena.step = Math.min(60, Number(params.get("step")) || 0); renderArena(); }
