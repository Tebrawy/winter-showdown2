// IEEE GUC — Winter Showdown Synchronization Engine (Firebase RTDB)

const DEFAULT_CONFIG = {
  eventTitle: "WINTER SHOWDOWN — IEEE GUC",
  venue: "Social Hub (GUC Campus)",
  tickerMessage: "WINTER SHOWDOWN AT SOCIAL HUB • Register your 3-player squad now! Top 4 qualify for Thursday Finals.",
  roundDurationSec: 120,
  staffPin: "2026",
  adminPin: "1998",
  registrationOpen: true,
  sunsetZone: "None",
  z1CorrectPts: 15,
  z1WrongPts: -5,
  z1StealPts: 10,
  z2BasePts: 60,
  z2ConePenaltySec: 2,
  z2FirstBonusPts: 15,
  z3DigitPts: 15,
  z3UnlockBonusPts: 15,
  z3WrongPts: -5,
  z3FirstBonusPts: 15,
  speedPtsPer2Sec: 1,
  matchWinBonusPts: 25
};

const DEFAULT_TIMELINE = [
  { id: "TL-01", day: "Day 1 — Wed Dec 16", timeWindow: "3:15 PM – 3:30 PM", title: "Doors Open & Walk-In Check-In", status: "LIVE NOW" },
  { id: "TL-02", day: "Day 1 — Wed Dec 16", timeWindow: "3:30 PM – 6:30 PM", title: "Open Qualifying Rounds", status: "Upcoming" },
  { id: "TL-03", day: "Day 1 — Wed Dec 16", timeWindow: "6:30 PM – 7:30 PM", title: "Sunset 2x Bonus Hour", status: "Upcoming" },
  { id: "TL-04", day: "Day 1 — Wed Dec 16", timeWindow: "7:30 PM – 8:00 PM", title: "Day 1 Standings Lock", status: "Upcoming" },
  { id: "TL-05", day: "Day 2 — Thu Dec 17", timeWindow: "3:00 PM – 3:30 PM", title: "Overflow Qualifiers", status: "Upcoming" },
  { id: "TL-06", day: "Day 2 — Thu Dec 17", timeWindow: "3:30 PM – 4:15 PM", title: "Top 4 Sudden-Death Semifinals", status: "Upcoming" },
  { id: "TL-07", day: "Day 2 — Thu Dec 17", timeWindow: "4:15 PM – 4:45 PM", title: "Championship Grand Final", status: "Upcoming" },
  { id: "TL-08", day: "Day 2 — Thu Dec 17", timeWindow: "4:45 PM – 5:00 PM", title: "Awards & Podium Photos", status: "Upcoming" }
];

const DEFAULT_FINALE = {
  SF1_A: { stage: "Semifinal 1", seedLabel: "Seed #1", squadName: "TBD", score: 0 },
  SF1_B: { stage: "Semifinal 1", seedLabel: "Seed #4", squadName: "TBD", score: 0 },
  SF2_A: { stage: "Semifinal 2", seedLabel: "Seed #2", squadName: "TBD", score: 0 },
  SF2_B: { stage: "Semifinal 2", seedLabel: "Seed #3", squadName: "TBD", score: 0 },
  FINAL_A: { stage: "Grand Final", seedLabel: "SF1 Winner", squadName: "TBD", score: 0 },
  FINAL_B: { stage: "Grand Final", seedLabel: "SF2 Winner", squadName: "TBD", score: 0 }
};

let db = null;
let rootRef = null;
let state = {
  config: { ...DEFAULT_CONFIG },
  squads: {},
  matchmakingPool: {},
  matches: {},
  timeline: DEFAULT_TIMELINE,
  finale: DEFAULT_FINALE,
  liveArena: {
    matchNum: 1,
    laneAId: "",
    laneAName: "Waiting for Squad",
    laneBId: "",
    laneBName: "Waiting for Squad",
    status: "IDLE",
    durationSec: 120,
    endTimestamp: 0,
    remainingSec: 120,
    buzzerWinner: "None",
    sunsetZone: "None"
  }
};

let staffRole = sessionStorage.getItem("ws_staff_role") || ""; // "" | "staff" | "admin"
let regMode = "trio";
let mySquadId = localStorage.getItem("ws_my_squad_id") || "";
let myPoolId = localStorage.getItem("ws_my_pool_id") || "";
let lastAlertedStatus = "";

// Initialize Snowfall Effect
function initSnow() {
  const canvas = document.getElementById("snow-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  const flakes = Array.from({ length: 55 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: Math.random() * 2.4 + 0.8,
    d: Math.random() * 0.6 + 0.25
  }));

  window.addEventListener("resize", () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  function draw() {
    ctx.clearRect(0, 0, width, height);
    const isLight = document.body.classList.contains("light-mode");
    ctx.fillStyle = isLight ? "rgba(2, 132, 199, 0.32)" : "rgba(224, 242, 254, 0.55)";
    ctx.beginPath();
    flakes.forEach((f) => {
      ctx.moveTo(f.x, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      f.y += f.d;
      f.x += Math.sin(f.y * 0.01) * 0.3;
      if (f.y > height) {
        f.y = -5;
        f.x = Math.random() * width;
      }
    });
    ctx.fill();
    requestAnimationFrame(draw);
  }
  draw();
}

// Theme Toggle (Dark Mode Default)
function initTheme() {
  const saved = localStorage.getItem("ws_theme") || "dark";
  const btn = document.getElementById("btn-theme-toggle");
  if (saved === "light") {
    document.body.classList.add("light-mode");
    btn.textContent = "🌙 Dark";
  } else {
    document.body.classList.remove("light-mode");
    btn.textContent = "☀️ Light";
  }

  btn.addEventListener("click", () => {
    const isLight = document.body.classList.toggle("light-mode");
    localStorage.setItem("ws_theme", isLight ? "light" : "dark");
    btn.textContent = isLight ? "🌙 Dark" : "☀️ Light";
  });
}

// Multi-Sensory Turn Alert (Audio Chime + Vibration + Notification)
function triggerTurnAlert(squadName, status) {
  if ("vibrate" in navigator) {
    navigator.vibrate([250, 120, 250, 120, 400]);
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.16, ctx.currentTime + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.18 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.18);
      osc.stop(ctx.currentTime + idx * 0.18 + 0.46);
    });
  } catch (e) {}

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("WINTER SHOWDOWN — YOUR TURN!", {
      body: `${squadName} is now ${status}! Report to the Social Hub Arena immediately.`
    });
  }
}

// Initialize Firebase Realtime Database
function initFirebase() {
  const dot = document.getElementById("sync-dot");
  const label = document.getElementById("sync-label");

  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(FIREBASE_CONFIG);
    }
    db = firebase.database();
    rootRef = db.ref(DB_ROOT);

    db.ref(".info/connected").on("value", (snap) => {
      if (snap.val() === true) {
        dot.classList.remove("offline");
        label.textContent = "Live Synced";
      } else {
        dot.classList.add("offline");
        label.textContent = "Reconnecting...";
      }
    });

    rootRef.on("value", (snapshot) => {
      const val = snapshot.val();
      if (!val) {
        seedInitialDatabase();
        return;
      }
      state.config = { ...DEFAULT_CONFIG, ...(val.config || {}) };
      state.squads = val.squads || {};
      state.matchmakingPool = val.matchmakingPool || {};
      state.matches = val.matches || {};
      state.timeline = val.timeline ? Object.values(val.timeline) : DEFAULT_TIMELINE;
      state.finale = { ...DEFAULT_FINALE, ...(val.finale || {}) };
      state.liveArena = { ...state.liveArena, ...(val.liveArena || {}) };

      checkAutoMatchmaking();
      renderAll();
    });
  } catch (err) {
    console.error("Firebase init error:", err);
    dot.classList.add("offline");
    label.textContent = "Offline Mode";
    renderAll();
  }
}

function seedInitialDatabase() {
  if (!rootRef) return;
  const timelineObj = {};
  DEFAULT_TIMELINE.forEach((item) => { timelineObj[item.id] = item; });
  rootRef.set({
    config: DEFAULT_CONFIG,
    timeline: timelineObj,
    finale: DEFAULT_FINALE,
    liveArena: state.liveArena
  });
}

// Auto-Pair Solos & Duos into 3-Player Squads
function checkAutoMatchmaking() {
  if (!rootRef) return;
  const poolEntries = Object.entries(state.matchmakingPool || {});
  if (!poolEntries.length) return;

  // Flatten individual players in queue order
  const queue = [];
  poolEntries.forEach(([poolId, entry]) => {
    (entry.players || []).forEach((playerName) => {
      queue.push({ poolId, playerName, contact: entry.contact, powerUp: entry.powerUp || "None" });
    });
  });

  if (queue.length >= 3) {
    const trio = queue.slice(0, 3);
    const nextNum = Object.keys(state.squads || {}).length + 101;
    const squadId = `SQ-${nextNum}`;
    const squadData = {
      squadId,
      squadName: `Arctic Trio #${nextNum}`,
      members: trio.map((p) => p.playerName),
      contact: trio[0].contact,
      entryType: "Auto-Matched Trio",
      powerUp: trio.find((p) => p.powerUp !== "None")?.powerUp || "None",
      queueStatus: "Waiting",
      assignedMatch: "",
      createdAt: Date.now()
    };

    const usedPoolIds = new Set(trio.map((p) => p.poolId));
    const updates = {};
    updates[`squads/${squadId}`] = squadData;
    usedPoolIds.forEach((pid) => {
      updates[`matchmakingPool/${pid}`] = null;
    });

    if (myPoolId && usedPoolIds.has(myPoolId)) {
      mySquadId = squadId;
      myPoolId = "";
      localStorage.setItem("ws_my_squad_id", squadId);
      localStorage.removeItem("ws_my_pool_id");
    }

    rootRef.update(updates);
  }
}

// Format mm:ss
function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function getComputedRemainingSec() {
  const a = state.liveArena;
  if (a.status === "RUNNING" && a.endTimestamp) {
    return Math.max(0, (a.endTimestamp - Date.now()) / 1000);
  }
  return a.remainingSec ?? a.durationSec ?? 120;
}

// Render Everything
function renderAll() {
  document.getElementById("ui-event-title").textContent = state.config.eventTitle;
  document.getElementById("ui-venue").textContent = state.config.venue;
  document.getElementById("ui-ticker").textContent = state.config.tickerMessage;

  // Arena strip
  const a = state.liveArena;
  document.getElementById("strip-lane-a").textContent = a.laneAName || "Waiting for Squad";
  document.getElementById("strip-lane-b").textContent = a.laneBName || "Waiting for Squad";
  document.getElementById("strip-match-label").textContent = `MATCH #${a.matchNum || 1} • ${a.status}`;
  document.getElementById("strip-sunset").textContent = `Sunset 2x: ${a.sunsetZone || "None"}`;
  document.getElementById("arena-sunset-select").value = a.sunsetZone || "None";

  renderRoleVisibility();
  renderMyPass();
  renderLeaderboard();
  renderScheduleAndBracket();
  renderMarshal();
  renderArenaControls();
  renderScorekeeper();
  renderAdmin();
}

function renderRoleVisibility() {
  const isStaff = staffRole === "staff" || staffRole === "admin";
  const isAdmin = staffRole === "admin";

  document.querySelectorAll(".staff-only").forEach((el) => el.classList.toggle("hidden", !isStaff));
  document.querySelectorAll(".admin-only").forEach((el) => el.classList.toggle("hidden", !isAdmin));

  document.getElementById("btn-staff-login").classList.toggle("hidden", isStaff);
  document.getElementById("btn-staff-logout").classList.toggle("hidden", !isStaff);
}

function renderMyPass() {
  const container = document.getElementById("my-pass-container");
  const squad = mySquadId ? state.squads[mySquadId] : null;
  const poolEntry = myPoolId ? state.matchmakingPool[myPoolId] : null;

  if (!squad && !poolEntry) {
    container.classList.add("hidden");
    return;
  }

  container.classList.remove("hidden");

  if (poolEntry && !squad) {
    container.innerHTML = `
      <div class="squad-pass">
        <div class="pass-header">
          <div>
            <span class="pass-id">MATCHMAKING QUEUE</span>
            <h3 style="margin-top: 6px;">Finding Teammates for Your Trio...</h3>
          </div>
          <span class="status-badge status-Waiting">Auto-Pairing</span>
        </div>
        <p class="muted">Registered Players: <strong>${poolEntry.players.join(", ")}</strong></p>
        <p class="muted" style="margin-top: 6px;">Keep this page open—as soon as 3 players are matched, your official Squad Pass will appear automatically.</p>
      </div>
    `;
    return;
  }

  const statusKey = (squad.queueStatus || "Waiting").replace(/\s+/g, "");
  const isCalled = squad.queueStatus === "On Deck" || squad.queueStatus === "In Arena";

  if (isCalled && lastAlertedStatus !== `${squad.squadId}:${squad.queueStatus}`) {
    lastAlertedStatus = `${squad.squadId}:${squad.queueStatus}`;
    triggerTurnAlert(squad.squadName, squad.queueStatus);
  }

  const squadMatches = Object.values(state.matches || {}).filter((m) => m.squadId === squad.squadId);
  const bestScore = squadMatches.length ? Math.max(...squadMatches.map((m) => Number(m.grandTotal) || 0)) : null;

  container.innerHTML = `
    <div class="squad-pass ${isCalled ? "alert-active" : ""}">
      <div class="pass-header">
        <div>
          <span class="pass-id">${squad.squadId}</span>
          <h3 style="margin-top: 6px; font-size: 1.25rem;">${squad.squadName}</h3>
        </div>
        <span class="status-badge status-${statusKey}">${squad.queueStatus || "Waiting"}</span>
      </div>

      ${isCalled ? `<div style="background: rgba(245,158,11,0.2); border: 1px solid #f59e0b; border-radius: 10px; padding: 10px; margin-bottom: 12px; font-weight: 800; color: #fbbf24;">🚨 YOUR SQUAD IS ${squad.queueStatus.toUpperCase()}! Report to the Social Hub Arena now!</div>` : ""}

      <div class="grid-3" style="margin-bottom: 12px;">
        <div><span class="muted">Zone 1 (Buzzer)</span><div><strong>${squad.members?.[0] || "—"}</strong></div></div>
        <div><span class="muted">Zone 2 (Agility)</span><div><strong>${squad.members?.[1] || "—"}</strong></div></div>
        <div><span class="muted">Zone 3 (Vault)</span><div><strong>${squad.members?.[2] || "—"}</strong></div></div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border);">
        <span class="muted">Power-Up: <strong>${squad.powerUp || "None"}</strong></span>
        <span class="muted">Best Score: <strong>${bestScore !== null ? bestScore + " pts" : "Not Played Yet"}</strong></span>
        <button class="btn btn-secondary btn-sm" onclick="clearSavedPass()">Switch Squad</button>
      </div>
    </div>
  `;
}

window.clearSavedPass = function () {
  mySquadId = "";
  myPoolId = "";
  localStorage.removeItem("ws_my_squad_id");
  localStorage.removeItem("ws_my_pool_id");
  renderMyPass();
};

function renderLeaderboard() {
  const tbody = document.getElementById("leaderboard-body");
  const matchList = Object.values(state.matches || {});
  if (!matchList.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">No scored matches yet.</td></tr>`;
    return;
  }

  // Best score per squad
  const bestBySquad = {};
  matchList.forEach((m) => {
    const prev = bestBySquad[m.squadId];
    if (!prev || Number(m.grandTotal) > Number(prev.grandTotal) || (Number(m.grandTotal) === Number(prev.grandTotal) && Number(m.tiebreakSec) < Number(prev.tiebreakSec))) {
      bestBySquad[m.squadId] = m;
    }
  });

  const sorted = Object.values(bestBySquad).sort((a, b) => {
    if (Number(b.grandTotal) !== Number(a.grandTotal)) return Number(b.grandTotal) - Number(a.grandTotal);
    return Number(a.tiebreakSec || 999) - Number(b.tiebreakSec || 999);
  });

  tbody.innerHTML = sorted.map((m, idx) => {
    const rank = idx + 1;
    const rankClass = rank <= 4 ? `rank-${rank}` : "";
    return `
      <tr class="${rank <= 4 ? "qualify-row" : ""}">
        <td><span class="rank-pill ${rankClass}">${rank}</span></td>
        <td><strong>${m.squadName}</strong> <span class="muted">(${m.squadId})</span></td>
        <td>${m.z1Final}</td>
        <td>${m.z2Final}</td>
        <td>${m.z3Final}</td>
        <td>+${m.matchBonus || 0}</td>
        <td><strong style="color: var(--accent); font-size: 0.98rem;">${m.grandTotal}</strong></td>
        <td class="muted">${m.tiebreakSec || 0}s</td>
      </tr>
    `;
  }).join("");
}

function renderScheduleAndBracket() {
  const tlContainer = document.getElementById("timeline-list");
  tlContainer.innerHTML = (state.timeline || []).map((t) => {
    const isLive = t.status === "LIVE NOW";
    return `
      <div style="padding: 10px 12px; border-radius: 12px; border: 1px solid ${isLive ? "var(--accent)" : "var(--border)"}; background: ${isLive ? "rgba(56,189,248,0.1)" : "transparent"}; margin-bottom: 8px;">
        <div style="display: flex; justify-content: space-between; gap: 8px;">
          <strong style="font-size: 0.88rem;">${t.title}</strong>
          <span class="status-badge ${isLive ? "status-InArena" : "status-Waiting"}">${t.status}</span>
        </div>
        <div class="muted" style="font-size: 0.78rem;">${t.day} • ${t.timeWindow}</div>
      </div>
    `;
  }).join("");

  const f = state.finale || DEFAULT_FINALE;
  const bracketHtml = (title, slotA, slotB) => `
    <div style="border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; background: var(--bg-elevated);">
      <div class="muted" style="font-size: 0.74rem; font-weight: 800; text-transform: uppercase; margin-bottom: 6px;">${title}</div>
      <div style="display: flex; justify-content: space-between; padding: 4px 0;">
        <span><strong>${slotA.seedLabel}:</strong> ${slotA.squadName}</span>
        <strong>${slotA.score}</strong>
      </div>
      <div style="display: flex; justify-content: space-between; padding: 4px 0; border-top: 1px solid var(--border);">
        <span><strong>${slotB.seedLabel}:</strong> ${slotB.squadName}</span>
        <strong>${slotB.score}</strong>
      </div>
    </div>
  `;

  document.getElementById("bracket-view").innerHTML =
    bracketHtml("Semifinal 1", f.SF1_A, f.SF1_B) +
    bracketHtml("Semifinal 2", f.SF2_A, f.SF2_B) +
    bracketHtml("Championship Grand Final", f.FINAL_A, f.FINAL_B);
}

function renderMarshal() {
  const squads = Object.values(state.squads || {});
  const selectA = document.getElementById("marshal-select-a");
  const selectB = document.getElementById("marshal-select-b");

  const options = `<option value="">-- Select Squad --</option>` + squads.map((s) =>
    `<option value="${s.squadId}">${s.squadId} — ${s.squadName} (${s.queueStatus})</option>`
  ).join("");

  selectA.innerHTML = options;
  selectB.innerHTML = options;
  if (state.liveArena.laneAId) selectA.value = state.liveArena.laneAId;
  if (state.liveArena.laneBId) selectB.value = state.liveArena.laneBId;

  const tbody = document.getElementById("marshal-squads-body");
  if (!squads.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">No squads registered yet.</td></tr>`;
  } else {
    tbody.innerHTML = squads.map((s) => {
      const statusKey = (s.queueStatus || "Waiting").replace(/\s+/g, "");
      return `
        <tr>
          <td><strong>${s.squadId}</strong></td>
          <td><strong>${s.squadName}</strong><div class="muted">${(s.members || []).join(" • ")}</div></td>
          <td class="muted">${s.powerUp || "None"}</td>
          <td><span class="status-badge status-${statusKey}">${s.queueStatus}</span></td>
          <td style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button class="btn btn-warning btn-sm" onclick="setSquadStatus('${s.squadId}', 'On Deck')">On Deck</button>
            <button class="btn btn-success btn-sm" onclick="setSquadStatus('${s.squadId}', 'In Arena')">In Arena</button>
            <button class="btn btn-secondary btn-sm" onclick="setSquadStatus('${s.squadId}', 'Waiting')">Reset</button>
          </td>
        </tr>
      `;
    }).join("");
  }

  const pool = Object.values(state.matchmakingPool || {});
  document.getElementById("pool-list").innerHTML = pool.length
    ? pool.map((p) => `<div>• <strong>${p.players.join(" & ")}</strong> (${p.contact})</div>`).join("")
    : "No solo/duo players waiting.";
}

window.setSquadStatus = function (squadId, queueStatus) {
  if (!rootRef) return;
  rootRef.child(`squads/${squadId}`).update({ queueStatus });
};

function renderArenaControls() {
  const a = state.liveArena;
  document.getElementById("ref-status-text").textContent = `Timer ${a.status} • Match #${a.matchNum || 1}`;
  document.getElementById("stage-match-info").textContent = `MATCH #${a.matchNum || 1} • ${a.status}`;
  document.getElementById("stage-lanes").textContent = `${a.laneAName}  VS  ${a.laneBName}`;
  document.getElementById("stage-ticker").textContent = state.config.tickerMessage;

  const btnA = document.getElementById("btn-buzz-a");
  const btnB = document.getElementById("btn-buzz-b");
  const banner = document.getElementById("buzzer-banner");

  btnA.textContent = `LANE A: ${a.laneAName}`;
  btnB.textContent = `LANE B: ${a.laneBName}`;
  btnA.classList.toggle("won", a.buzzerWinner === "A");
  btnB.classList.toggle("won", a.buzzerWinner === "B");

  if (a.buzzerWinner === "A") {
    banner.textContent = `🔒 LOCKED BY LANE A (${a.laneAName})!`;
    banner.style.color = "var(--lane-a)";
  } else if (a.buzzerWinner === "B") {
    banner.textContent = `🔒 LOCKED BY LANE B (${a.laneBName})!`;
    banner.style.color = "var(--lane-b)";
  } else {
    banner.textContent = "Ready — First tap locks out the opponent";
    banner.style.color = "var(--text-muted)";
  }
}

// Simplified Scorekeeper: ONLY show unscored squads!
function renderScorekeeper() {
  const scoredSquadIds = new Set(Object.values(state.matches || {}).map((m) => m.squadId));
  const unscoredSquads = Object.values(state.squads || {}).filter((s) => !scoredSquadIds.has(s.squadId));

  const scSelect = document.getElementById("sc-squad");
  const prevVal = scSelect.value;
  if (!unscoredSquads.length) {
    scSelect.innerHTML = `<option value="">All registered squads have been scored!</option>`;
  } else {
    scSelect.innerHTML = unscoredSquads.map((s) =>
      `<option value="${s.squadId}">${s.squadId} — ${s.squadName} (${s.queueStatus})</option>`
    ).join("");
    if (unscoredSquads.some((s) => s.squadId === prevVal)) {
      scSelect.value = prevVal;
    }
  }

  document.getElementById("sc-match-num").value = state.liveArena.matchNum || 1;
  document.getElementById("sc-sunset").value = state.liveArena.sunsetZone || "None";
  recalcScorePreview();
}

function calculateScores() {
  const cfg = state.config;
  const sunset = document.getElementById("sc-sunset").value;

  const z1Correct = Number(document.getElementById("sc-z1-correct").value) || 0;
  const z1Wrong = Number(document.getElementById("sc-z1-wrong").value) || 0;
  const z1Steal = Number(document.getElementById("sc-z1-steal").value) || 0;
  let z1Raw = z1Correct * cfg.z1CorrectPts + z1Wrong * cfg.z1WrongPts + z1Steal * cfg.z1StealPts;
  let z1Final = sunset === "Z1" ? z1Raw * 2 : z1Raw;

  const z2Done = document.getElementById("sc-z2-done").value === "Yes";
  const z2RawSec = Number(document.getElementById("sc-z2-sec").value) || 120;
  const z2Faults = Number(document.getElementById("sc-z2-faults").value) || 0;
  const z2First = document.getElementById("sc-z2-first").value === "Yes";
  const z2AdjSec = z2RawSec + z2Faults * cfg.z2ConePenaltySec;
  let z2Raw = 0;
  if (z2Done) {
    const speedBonus = Math.max(0, Math.floor((120 - z2AdjSec) / 2)) * cfg.speedPtsPer2Sec;
    z2Raw = cfg.z2BasePts + speedBonus + (z2First ? cfg.z2FirstBonusPts : 0);
  }
  let z2Final = sunset === "Z2" ? z2Raw * 2 : z2Raw;

  const z3Digits = Math.min(4, Math.max(0, Number(document.getElementById("sc-z3-digits").value) || 0));
  const z3Wrong = Number(document.getElementById("sc-z3-wrong").value) || 0;
  const z3RawSec = Number(document.getElementById("sc-z3-sec").value) || 120;
  const z3First = document.getElementById("sc-z3-first").value === "Yes";
  let z3Raw = z3Digits * cfg.z3DigitPts + z3Wrong * cfg.z3WrongPts;
  if (z3Digits === 4) {
    const speedBonus = Math.max(0, Math.floor((120 - z3RawSec) / 2)) * cfg.speedPtsPer2Sec;
    z3Raw += cfg.z3UnlockBonusPts + speedBonus + (z3First ? cfg.z3FirstBonusPts : 0);
  }
  let z3Final = sunset === "Z3" ? z3Raw * 2 : z3Raw;

  const matchBonus = document.getElementById("sc-win").value === "Yes" ? cfg.matchWinBonusPts : 0;
  const grandTotal = z1Final + z2Final + z3Final + matchBonus;
  const tiebreakSec = (z2Done ? z2AdjSec : 120) + (z3Digits === 4 ? z3RawSec : 120);

  return { z1Raw, z1Final, z2RawSec, z2Faults, z2Done, z2First, z2Final, z3RawSec, z3Digits, z3Wrong, z3First, z3Final, matchBonus, grandTotal, tiebreakSec };
}

function recalcScorePreview() {
  const s = calculateScores();
  document.getElementById("prev-z1").textContent = s.z1Final;
  document.getElementById("prev-z2").textContent = s.z2Final;
  document.getElementById("prev-z3").textContent = s.z3Final;
  document.getElementById("prev-total").textContent = s.grandTotal;
}

function renderAdmin() {
  if (staffRole !== "admin") return;
  document.getElementById("cfg-ticker").value = state.config.tickerMessage || "";
  document.getElementById("cfg-reg-open").value = String(state.config.registrationOpen !== false);

  const f = state.finale || DEFAULT_FINALE;
  document.getElementById("admin-finale-editor").innerHTML = Object.entries(f).map(([slotId, slot]) => `
    <div style="display: grid; grid-template-columns: 1fr 2fr 80px; gap: 8px; align-items: center; margin-bottom: 8px;">
      <span class="muted"><strong>${slot.seedLabel}</strong></span>
      <input type="text" data-fslot="${slotId}" data-ffield="squadName" value="${slot.squadName}" />
      <input type="number" data-fslot="${slotId}" data-ffield="score" value="${slot.score}" />
    </div>
  `).join("");

  document.getElementById("admin-timeline-editor").innerHTML = (state.timeline || []).map((t) => `
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border);">
      <span><strong>${t.id}:</strong> ${t.title} <span class="muted">(${t.timeWindow})</span></span>
      <select style="width: auto; padding: 6px 10px;" onchange="updateTimelineStatus('${t.id}', this.value)">
        <option value="Upcoming" ${t.status === "Upcoming" ? "selected" : ""}>Upcoming</option>
        <option value="LIVE NOW" ${t.status === "LIVE NOW" ? "selected" : ""}>LIVE NOW</option>
        <option value="Done" ${t.status === "Done" ? "selected" : ""}>Done</option>
      </select>
    </div>
  `).join("");
}

window.updateTimelineStatus = function (id, status) {
  if (!rootRef) return;
  rootRef.child(`timeline/${id}`).update({ status });
};

// Event Listeners & Live Ticker Loop
document.addEventListener("DOMContentLoaded", () => {
  initSnow();
  initTheme();
  initFirebase();

  // Live 250ms Clock Loop
  setInterval(() => {
    const rem = getComputedRemainingSec();
    const formatted = formatClock(rem);
    const isUrgent = rem <= 15 && state.liveArena.status === "RUNNING";

    ["strip-clock", "ref-clock", "stage-clock"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.textContent = formatted;
        el.classList.toggle("urgent", isUrgent);
      }
    });
  }, 250);

  // Tab Navigation
  document.getElementById("nav-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.remove("hidden");
  });

  // Registration Mode Selector (Trio / Duo / Solo)
  document.getElementById("reg-mode-selector").addEventListener("click", (e) => {
    const pill = e.target.closest(".mode-pill");
    if (!pill) return;
    regMode = pill.dataset.mode;
    document.querySelectorAll(".mode-pill").forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");

    document.getElementById("group-squad-name").classList.toggle("hidden", regMode !== "trio");
    document.getElementById("group-p2").classList.toggle("hidden", regMode === "solo");
    document.getElementById("group-p3").classList.toggle("hidden", regMode !== "trio");
    document.getElementById("lbl-p1").textContent = regMode === "trio" ? "Player 1 (Zone 1 • Buzzer)" : "Player 1 Name";
  });

  // Submit Registration
  document.getElementById("reg-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.config.registrationOpen === false) {
      alert("Registration is currently closed by the organizers.");
      return;
    }

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    const p1 = document.getElementById("reg-p1").value.trim();
    const p2 = document.getElementById("reg-p2").value.trim();
    const p3 = document.getElementById("reg-p3").value.trim();
    const contact = document.getElementById("reg-contact").value.trim();
    const powerUp = document.getElementById("reg-powerup").value;

    if (regMode === "trio") {
      if (!p1 || !p2 || !p3) {
        alert("Please enter all 3 player names for a Full Trio.");
        return;
      }
      const nextNum = Object.keys(state.squads || {}).length + 101;
      const squadId = `SQ-${nextNum}`;
      const squadName = document.getElementById("reg-squad-name").value.trim() || `Squad #${nextNum}`;
      const squadData = {
        squadId,
        squadName,
        members: [p1, p2, p3],
        contact,
        entryType: "Walk-In / Online Trio",
        powerUp,
        queueStatus: "Waiting",
        assignedMatch: "",
        createdAt: Date.now()
      };
      mySquadId = squadId;
      localStorage.setItem("ws_my_squad_id", squadId);
      if (rootRef) {
        rootRef.child(`squads/${squadId}`).set(squadData);
      } else {
        state.squads[squadId] = squadData;
        renderAll();
      }
      e.target.reset();
    } else {
      const players = regMode === "duo" ? [p1, p2].filter(Boolean) : [p1];
      if (regMode === "duo" && players.length < 2) {
        alert("Please enter both player names for a Duo.");
        return;
      }
      const poolId = `POOL-${Date.now()}`;
      myPoolId = poolId;
      localStorage.setItem("ws_my_pool_id", poolId);
      const entry = { poolId, players, contact, powerUp, createdAt: Date.now() };
      if (rootRef) {
        rootRef.child(`matchmakingPool/${poolId}`).set(entry);
      } else {
        state.matchmakingPool[poolId] = entry;
        renderAll();
      }
      e.target.reset();
    }
  });

  // Load Existing Squad Pass
  document.getElementById("btn-load-pass").addEventListener("click", () => {
    const id = document.getElementById("lookup-squad-id").value.trim().toUpperCase();
    if (!id || !state.squads[id]) {
      alert("Squad ID not found. Check your Squad ID (e.g. SQ-101).");
      return;
    }
    mySquadId = id;
    localStorage.setItem("ws_my_squad_id", id);
    renderMyPass();
  });

  // Staff PIN Login / Logout
  const pinModal = document.getElementById("pin-modal");
  document.getElementById("btn-staff-login").addEventListener("click", () => {
    document.getElementById("pin-error").classList.add("hidden");
    document.getElementById("pin-input").value = "";
    pinModal.classList.remove("hidden");
    document.getElementById("pin-input").focus();
  });

  document.getElementById("btn-pin-cancel").addEventListener("click", () => pinModal.classList.add("hidden"));

  document.getElementById("btn-pin-submit").addEventListener("click", () => {
    const pin = document.getElementById("pin-input").value.trim();
    if (pin === String(state.config.adminPin || "1998")) {
      staffRole = "admin";
      sessionStorage.setItem("ws_staff_role", "admin");
      pinModal.classList.add("hidden");
      renderAll();
    } else if (pin === String(state.config.staffPin || "2026")) {
      staffRole = "staff";
      sessionStorage.setItem("ws_staff_role", "staff");
      pinModal.classList.add("hidden");
      renderAll();
    } else {
      document.getElementById("pin-error").classList.remove("hidden");
    }
  });

  document.getElementById("btn-staff-logout").addEventListener("click", () => {
    staffRole = "";
    sessionStorage.removeItem("ws_staff_role");
    document.querySelector('[data-tab="tab-register"]').click();
    renderAll();
  });

  // Stage Clock Overlay
  document.getElementById("btn-stage-open").addEventListener("click", () => {
    document.getElementById("stage-overlay").classList.remove("hidden");
  });
  document.getElementById("btn-stage-close").addEventListener("click", () => {
    document.getElementById("stage-overlay").classList.add("hidden");
  });

  // Queue Marshal Lane Assignment
  document.getElementById("btn-assign-a").addEventListener("click", () => {
    const id = document.getElementById("marshal-select-a").value;
    const sq = state.squads[id];
    if (!rootRef) return;
    rootRef.child("liveArena").update({
      laneAId: id,
      laneAName: sq ? `${sq.squadName} (${sq.squadId})` : "Waiting for Squad"
    });
    if (sq) rootRef.child(`squads/${id}`).update({ queueStatus: "In Arena" });
  });

  document.getElementById("btn-assign-b").addEventListener("click", () => {
    const id = document.getElementById("marshal-select-b").value;
    const sq = state.squads[id];
    if (!rootRef) return;
    rootRef.child("liveArena").update({
      laneBId: id,
      laneBName: sq ? `${sq.squadName} (${sq.squadId})` : "Waiting for Squad"
    });
    if (sq) rootRef.child(`squads/${id}`).update({ queueStatus: "In Arena" });
  });

  document.getElementById("btn-force-pair").addEventListener("click", () => checkAutoMatchmaking());

  // Arena Timer & Buzzer Controls
  document.getElementById("btn-timer-start").addEventListener("click", () => {
    if (!rootRef) return;
    const rem = getComputedRemainingSec();
    rootRef.child("liveArena").update({
      status: "RUNNING",
      endTimestamp: Date.now() + rem * 1000
    });
  });

  document.getElementById("btn-timer-pause").addEventListener("click", () => {
    if (!rootRef) return;
    const rem = getComputedRemainingSec();
    rootRef.child("liveArena").update({
      status: "PAUSED",
      remainingSec: rem,
      endTimestamp: 0
    });
  });

  document.getElementById("btn-timer-reset").addEventListener("click", () => {
    if (!rootRef) return;
    const dur = Number(state.config.roundDurationSec) || 120;
    rootRef.child("liveArena").update({
      status: "IDLE",
      durationSec: dur,
      remainingSec: dur,
      endTimestamp: 0,
      buzzerWinner: "None"
    });
  });

  document.getElementById("btn-next-match").addEventListener("click", () => {
    if (!rootRef) return;
    const dur = Number(state.config.roundDurationSec) || 120;
    rootRef.child("liveArena").update({
      matchNum: (Number(state.liveArena.matchNum) || 1) + 1,
      status: "IDLE",
      remainingSec: dur,
      endTimestamp: 0,
      buzzerWinner: "None"
    });
  });

  document.getElementById("arena-sunset-select").addEventListener("change", (e) => {
    if (!rootRef) return;
    rootRef.child("liveArena").update({ sunsetZone: e.target.value });
  });

  document.getElementById("btn-buzz-a").addEventListener("click", () => {
    if (!rootRef || state.liveArena.buzzerWinner !== "None") return;
    rootRef.child("liveArena").update({ buzzerWinner: "A" });
  });

  document.getElementById("btn-buzz-b").addEventListener("click", () => {
    if (!rootRef || state.liveArena.buzzerWinner !== "None") return;
    rootRef.child("liveArena").update({ buzzerWinner: "B" });
  });

  document.getElementById("btn-buzzer-reset").addEventListener("click", () => {
    if (!rootRef) return;
    rootRef.child("liveArena").update({ buzzerWinner: "None" });
  });

  // Scorekeeper Live Calculation & Submit
  document.getElementById("score-form").addEventListener("input", recalcScorePreview);
  document.getElementById("score-form").addEventListener("change", recalcScorePreview);

  document.getElementById("score-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const squadId = document.getElementById("sc-squad").value;
    const squad = state.squads[squadId];
    if (!squad) {
      alert("Please select an unscored squad.");
      return;
    }

    const matchNum = Number(document.getElementById("sc-match-num").value) || 1;
    const side = document.getElementById("sc-side").value;
    const sunsetZone = document.getElementById("sc-sunset").value;
    const scores = calculateScores();

    const recordKey = `M${matchNum}_${squadId}`;
    const matchRecord = {
      recordKey,
      matchNum,
      side,
      squadId,
      squadName: squad.squadName,
      members: squad.members,
      powerUp: squad.powerUp || "None",
      sunsetZone,
      ...scores,
      updatedAt: new Date().toISOString()
    };

    if (rootRef) {
      rootRef.update({
        [`matches/${recordKey}`]: matchRecord,
        [`squads/${squadId}/queueStatus`]: "Completed"
      });
    }
    alert(`Saved scorecard for ${squad.squadName}: ${scores.grandTotal} pts!`);
    e.target.reset();
    recalcScorePreview();
  });

  // Admin Save Config & Finals Bracket
  document.getElementById("btn-save-config").addEventListener("click", () => {
    if (!rootRef) return;
    rootRef.child("config").update({
      tickerMessage: document.getElementById("cfg-ticker").value.trim(),
      registrationOpen: document.getElementById("cfg-reg-open").value === "true"
    });
    alert("Live event config updated!");
  });

  document.getElementById("btn-save-finale").addEventListener("click", () => {
    if (!rootRef) return;
    const updates = {};
    document.querySelectorAll("[data-fslot]").forEach((inp) => {
      const slot = inp.dataset.fslot;
      const field = inp.dataset.ffield;
      updates[`finale/${slot}/${field}`] = field === "score" ? Number(inp.value) || 0 : inp.value.trim();
    });
    rootRef.update(updates);
    alert("Finals bracket updated!");
  });

  // Export CSV Backup
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    const rows = [["MatchNum", "Side", "SquadID", "SquadName", "Z1", "Z2", "Z3", "Bonus", "GrandTotal", "TiebreakSec"]];
    Object.values(state.matches || {}).forEach((m) => {
      rows.push([m.matchNum, m.side, m.squadId, `"${m.squadName}"`, m.z1Final, m.z2Final, m.z3Final, m.matchBonus, m.grandTotal, m.tiebreakSec]);
    });
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Winter_Showdown_Standings.csv";
    a.click();
    URL.revokeObjectURL(url);
  });
});
