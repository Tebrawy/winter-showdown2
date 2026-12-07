import { initializeApp, getApps, deleteApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
  set,
  update,
  runTransaction
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-database.js";
import { DEFAULT_FIREBASE_CONFIG } from "./firebase-config.js";

// ============================================================
// IEEE GUC — WINTER SHOWDOWN (DEC 16–17, 2026)
// Real-Time Multi-Device Engine (Firebase + Local Fallback)
// ============================================================

const STORAGE_KEY = "ieee_winter_showdown_state_v2";
const FB_OVERRIDE_KEY = "ieee_winter_showdown_fb_config_v2";

const DEFAULT_CONFIG = {
  eventTitle: "WINTER SHOWDOWN — IEEE GUC",
  venue: "Social Hub (GUC Campus)",
  tickerMessage:
    "WINTER SHOWDOWN — IEEE GUC • Wed Dec 16 (Qualifiers 3:30–8:00 PM) & Thu Dec 17 (Top 4 Finals 3:30–5:00 PM) • Max 3 Players/Squad (Solos & Duos Auto-Paired)!",
  roundDurationSec: 120,
  staffPin: "2026",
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

function createInitialState() {
  return {
    config: { ...DEFAULT_CONFIG },
    squads: {},
    pool: {},
    matches: {},
    arena: {
      matchNum: 1,
      stage: "QUALIFIER",
      sunsetZone: "None",
      teamAId: "",
      teamBId: "",
      timer: {
        status: "idle", // idle | running | paused | ended
        durationSec: 120,
        startedAtMs: 0,
        remainingSec: 120
      },
      buzzer: {
        winnerSide: "", // "" | "A" | "B"
        winnerName: "",
        buzzedAtMs: 0
      },
      liveZ1: {
        A: { correct: 0, wrong: 0, steal: 0 },
        B: { correct: 0, wrong: 0, steal: 0 }
      }
    },
    finale: {
      SF1_A: { stage: "Semifinal 1", seed: "Seed #1", name: "TBD (Rank #1)", score: 0 },
      SF1_B: { stage: "Semifinal 1", seed: "Seed #4", name: "TBD (Rank #4)", score: 0 },
      SF2_A: { stage: "Semifinal 2", seed: "Seed #2", name: "TBD (Rank #2)", score: 0 },
      SF2_B: { stage: "Semifinal 2", seed: "Seed #3", name: "TBD (Rank #3)", score: 0 },
      FINAL_A: { stage: "Grand Final", seed: "SF1 Winner", name: "SF1 Winner", score: 0 },
      FINAL_B: { stage: "Grand Final", seed: "SF2 Winner", name: "SF2 Winner", score: 0 }
    }
  };
}

let state = loadLocalState();
let db = null;
let isFirebaseLive = false;
let serverOffsetMs = 0;
let staffUnlocked = false;
let lastBuzzerTimestamp = 0;

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      config: { ...base.config, ...(parsed.config || {}) },
      arena: {
        ...base.arena,
        ...(parsed.arena || {}),
        timer: { ...base.arena.timer, ...(parsed.arena?.timer || {}) },
        buzzer: { ...base.arena.buzzer, ...(parsed.arena?.buzzer || {}) },
        liveZ1: {
          A: { ...base.arena.liveZ1.A, ...(parsed.arena?.liveZ1?.A || {}) },
          B: { ...base.arena.liveZ1.B, ...(parsed.arena?.liveZ1?.B || {}) }
        }
      },
      finale: { ...base.finale, ...(parsed.finale || {}) }
    };
  } catch {
    return createInitialState();
  }
}

function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn("LocalStorage save skipped:", err);
  }
}

function nowSyncedMs() {
  return Date.now() + serverOffsetMs;
}

// ============================================================
// FIREBASE CONNECTION & REAL-TIME SYNC
// ============================================================
function getActiveFirebaseConfig() {
  try {
    const saved = localStorage.getItem(FB_OVERRIDE_KEY);
    if (saved) return JSON.parse(saved);
  } catch {}
  return DEFAULT_FIREBASE_CONFIG;
}

function isValidFirebaseConfig(cfg) {
  return (
    cfg &&
    typeof cfg.databaseURL === "string" &&
    cfg.databaseURL.startsWith("https://") &&
    !cfg.databaseURL.includes("PASTE_YOUR")
  );
}

async function initBackend() {
  const cfg = getActiveFirebaseConfig();
  const pill = document.getElementById("connectionPill");
  const label = document.getElementById("connectionLabel");

  if (!isValidFirebaseConfig(cfg)) {
    isFirebaseLive = false;
    db = null;
    pill.classList.remove("online");
    pill.classList.add("offline");
    label.textContent = "Local Demo Mode (Click to Link Firebase)";
    renderAll();
    return;
  }

  try {
    for (const existing of getApps()) {
      await deleteApp(existing);
    }
    const app = initializeApp(cfg);
    db = getDatabase(app);

    onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
      serverOffsetMs = snap.val() || 0;
    });

    onValue(ref(db, ".info/connected"), (snap) => {
      const connected = Boolean(snap.val());
      isFirebaseLive = connected;
      pill.classList.toggle("online", connected);
      pill.classList.toggle("offline", !connected);
      label.textContent = connected
        ? "Firebase Live Sync Active"
        : "Connecting to Firebase...";
    });

    onValue(ref(db, "winterShowdown"), (snap) => {
      const val = snap.val();
      if (!val) {
        set(ref(db, "winterShowdown"), state);
        return;
      }
      const base = createInitialState();
      state = {
        ...base,
        ...val,
        config: { ...base.config, ...(val.config || {}) },
        squads: val.squads || {},
        pool: val.pool || {},
        matches: val.matches || {},
        arena: {
          ...base.arena,
          ...(val.arena || {}),
          timer: { ...base.arena.timer, ...(val.arena?.timer || {}) },
          buzzer: { ...base.arena.buzzer, ...(val.arena?.buzzer || {}) },
          liveZ1: {
            A: { ...base.arena.liveZ1.A, ...(val.arena?.liveZ1?.A || {}) },
            B: { ...base.arena.liveZ1.B, ...(val.arena?.liveZ1?.B || {}) }
          }
        },
        finale: { ...base.finale, ...(val.finale || {}) }
      };
      saveLocalState();
      handleBuzzerAlertSideEffects();
      renderAll();
    });
  } catch (err) {
    console.error("Firebase init failed:", err);
    isFirebaseLive = false;
    pill.classList.remove("online");
    pill.classList.add("offline");
    label.textContent = "Firebase Error — Running Local Mode";
    renderAll();
  }
}

async function commitPath(path, value) {
  saveLocalState();
  if (db) {
    await set(ref(db, `winterShowdown/${path}`), value);
  } else {
    renderAll();
  }
}

async function patchPath(path, partial) {
  saveLocalState();
  if (db) {
    await update(ref(db, `winterShowdown/${path}`), partial);
  } else {
    renderAll();
  }
}

// ============================================================
// WEB AUDIO BUZZER SYNTHESIZER (NO EXTERNAL MP3 REQUIRED)
// ============================================================
function playBuzzerTone(side = "A") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(side === "A" ? 520 : 390, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(side === "A" ? 780 : 280, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {}
}

function handleBuzzerAlertSideEffects() {
  const bz = state.arena.buzzer;
  if (bz && bz.winnerSide && bz.buzzedAtMs && bz.buzzedAtMs !== lastBuzzerTimestamp) {
    lastBuzzerTimestamp = bz.buzzedAtMs;
    playBuzzerTone(bz.winnerSide);
  }
}

// ============================================================
// SOLO & DUO AUTO-MATCHMAKING INTO 3-PLAYER TRIOS (NO PLAYER 4)
// ============================================================
function nextSquadId() {
  const nums = Object.keys(state.squads || {})
    .map((id) => parseInt(id.replace(/\D/g, ""), 10))
    .filter((n) => !Number.isNaN(n));
  const maxNum = nums.length ? Math.max(...nums) : 100;
  return `SQ-${maxNum + 1}`;
}

function tryAutoPairPool() {
  const entries = Object.values(state.pool || {}).sort((a, b) => a.createdAt - b.createdAt);
  const duos = entries.filter((e) => e.players.length === 2);
  const solos = entries.filter((e) => e.players.length === 1);
  const formedSquads = [];

  // 1. Pair Duo (2) + Solo (1) -> Trio (3)
  while (duos.length > 0 && solos.length > 0) {
    const duo = duos.shift();
    const solo = solos.shift();
    const combinedPlayers = [...duo.players, ...solo.players].slice(0, 3);
    const newSquad = buildAutoTrioSquad(
      duo.preferredName || `${duo.players[0].name.split(" ")[0]} & ${solo.players[0].name.split(" ")[0]} Trio`,
      combinedPlayers,
      duo.contact || solo.contact,
      duo.channel === "Walk-In" || solo.channel === "Walk-In" ? "Walk-In" : "Pre-Registered",
      duo.powerUp !== "None" ? duo.powerUp : solo.powerUp
    );
    state.squads[newSquad.id] = newSquad;
    delete state.pool[duo.poolId];
    delete state.pool[solo.poolId];
    formedSquads.push(newSquad);
  }

  // 2. Pair 3 Solos (1 + 1 + 1) -> Trio (3)
  while (solos.length >= 3) {
    const s1 = solos.shift();
    const s2 = solos.shift();
    const s3 = solos.shift();
    const combinedPlayers = [s1.players[0], s2.players[0], s3.players[0]];
    const newSquad = buildAutoTrioSquad(
      `Wildcard Trio ${s1.players[0].name.split(" ")[0]}`,
      combinedPlayers,
      s1.contact,
      [s1.channel, s2.channel, s3.channel].includes("Walk-In") ? "Walk-In" : "Pre-Registered",
      [s1.powerUp, s2.powerUp, s3.powerUp].find((p) => p && p !== "None") || "None"
    );
    state.squads[newSquad.id] = newSquad;
    delete state.pool[s1.poolId];
    delete state.pool[s2.poolId];
    delete state.pool[s3.poolId];
    formedSquads.push(newSquad);
  }

  return formedSquads;
}

function buildAutoTrioSquad(name, players, contact, channel, powerUp) {
  const id = nextSquadId();
  const isWalkIn = channel === "Walk-In";
  return {
    id,
    name: name.trim() || `Trio ${id}`,
    players: players.slice(0, 3).map((p, idx) => ({
      role: idx === 0 ? "Z1 Reflex" : idx === 1 ? "Z2 Runner" : "Z3 Decoder",
      name: p.name,
      gucId: p.gucId,
      major: p.major || ""
    })),
    contact,
    channel,
    powerUp: powerUp || "None",
    status: isWalkIn ? "Queued" : "Pre-Registered",
    queueOrder: Date.now(),
    bestScore: null,
    bestTiebreakSec: 999,
    createdAt: Date.now()
  };
}

// ============================================================
// SCORING ENGINE (EXACT RULES FROM PROPOSAL & LIVE DB)
// ============================================================
function computeSideScores(inputs, powerUp, sunsetZone) {
  const cfg = state.config;

  // Zone 1: Buzzer Blitz (+15 correct, -5 wrong, +10 steal)
  const z1Raw =
    inputs.z1Correct * cfg.z1CorrectPts +
    inputs.z1Wrong * cfg.z1WrongPts +
    inputs.z1Steal * cfg.z1StealPts;
  const z1Final = sunsetZone === "Zone 1" ? z1Raw * 2 : z1Raw;

  // Zone 2: Agility Sprint (+60 completion, +1 pt per 2s remaining after -2s/cone fault, +15 first finish)
  let z2Raw = 0;
  let z2Elapsed = 120;
  if (inputs.z2Done) {
    const netRem = Math.max(0, inputs.z2Rem - inputs.z2Faults * cfg.z2ConePenaltySec);
    const speedPts = Math.floor(netRem / 2) * cfg.speedPtsPer2Sec;
    const firstPts = inputs.z2First ? cfg.z2FirstBonusPts : 0;
    z2Raw = cfg.z2BasePts + speedPts + firstPts;
    z2Elapsed = Math.max(0, 120 - netRem);
  }
  const z2Final = sunsetZone === "Zone 2" ? z2Raw * 2 : z2Raw;

  // Zone 3: The IEEE Vault (+15/digit, +15 full unlock, -5 wrong, +1 pt/2s remaining on unlock, +15 first unlock)
  const digits = Math.min(4, Math.max(0, inputs.z3Digits));
  const unlocked = digits === 4;
  let powerBonusSec = 0;
  if (powerUp && powerUp.includes("+10s")) powerBonusSec = 10;
  if (powerUp && powerUp.includes("+15s")) powerBonusSec = 15;

  const effectiveZ3Rem = unlocked ? Math.min(120, inputs.z3Rem + powerBonusSec) : 0;
  const z3SpeedPts = unlocked ? Math.floor(effectiveZ3Rem / 2) * cfg.speedPtsPer2Sec : 0;
  const z3UnlockPts = unlocked ? cfg.z3UnlockBonusPts : 0;
  const z3FirstPts = unlocked && inputs.z3First ? cfg.z3FirstBonusPts : 0;
  const z3Raw =
    digits * cfg.z3DigitPts +
    z3UnlockPts +
    z3SpeedPts +
    z3FirstPts +
    inputs.z3Wrong * cfg.z3WrongPts;
  const z3Final = sunsetZone === "Zone 3" ? z3Raw * 2 : z3Raw;

  const subtotal = z1Final + z2Final + z3Final;
  const z3Elapsed = unlocked ? Math.max(0, 120 - inputs.z3Rem) : 120;
  const tiebreakSec = z2Elapsed + z3Elapsed;

  return { z1Final, z2Final, z3Final, subtotal, tiebreakSec };
}

function recalculateScorePreview() {
  const squadA = state.squads[state.arena.teamAId];
  const squadB = state.squads[state.arena.teamBId];
  const sunset = state.arena.sunsetZone || "None";

  const inA = {
    z1Correct: Number(document.getElementById("a_z1_correct").value || 0),
    z1Wrong: Number(document.getElementById("a_z1_wrong").value || 0),
    z1Steal: Number(document.getElementById("a_z1_steal").value || 0),
    z2Done: document.getElementById("a_z2_done").value === "1",
    z2Rem: Number(document.getElementById("a_z2_rem").value || 0),
    z2Faults: Number(document.getElementById("a_z2_faults").value || 0),
    z2First: document.getElementById("a_z2_first").checked,
    z3Digits: Number(document.getElementById("a_z3_digits").value || 0),
    z3Rem: Number(document.getElementById("a_z3_rem").value || 0),
    z3Wrong: Number(document.getElementById("a_z3_wrong").value || 0),
    z3First: document.getElementById("a_z3_first").checked
  };

  const inB = {
    z1Correct: Number(document.getElementById("b_z1_correct").value || 0),
    z1Wrong: Number(document.getElementById("b_z1_wrong").value || 0),
    z1Steal: Number(document.getElementById("b_z1_steal").value || 0),
    z2Done: document.getElementById("b_z2_done").value === "1",
    z2Rem: Number(document.getElementById("b_z2_rem").value || 0),
    z2Faults: Number(document.getElementById("b_z2_faults").value || 0),
    z2First: document.getElementById("b_z2_first").checked,
    z3Digits: Number(document.getElementById("b_z3_digits").value || 0),
    z3Rem: Number(document.getElementById("b_z3_rem").value || 0),
    z3Wrong: Number(document.getElementById("b_z3_wrong").value || 0),
    z3First: document.getElementById("b_z3_first").checked
  };

  const resA = computeSideScores(inA, squadA?.powerUp, sunset);
  const resB = computeSideScores(inB, squadB?.powerUp, sunset);

  let winA = 0;
  let winB = 0;
  if (resA.subtotal > resB.subtotal) winA = state.config.matchWinBonusPts;
  else if (resB.subtotal > resA.subtotal) winB = state.config.matchWinBonusPts;
  else if (resA.subtotal > 0 && resA.subtotal === resB.subtotal) {
    if (resA.tiebreakSec < resB.tiebreakSec) winA = state.config.matchWinBonusPts;
    else if (resB.tiebreakSec < resA.tiebreakSec) winB = state.config.matchWinBonusPts;
  }

  document.getElementById("a_z1_pts").textContent = resA.z1Final;
  document.getElementById("a_z2_pts").textContent = resA.z2Final;
  document.getElementById("a_z3_pts").textContent = resA.z3Final;
  document.getElementById("a_win_bonus").textContent = winA;
  document.getElementById("a_grand_total").textContent = resA.subtotal + winA;

  document.getElementById("b_z1_pts").textContent = resB.z1Final;
  document.getElementById("b_z2_pts").textContent = resB.z2Final;
  document.getElementById("b_z3_pts").textContent = resB.z3Final;
  document.getElementById("b_win_bonus").textContent = winB;
  document.getElementById("b_grand_total").textContent = resB.subtotal + winB;

  return { resA, resB, winA, winB };
}

// ============================================================
// SYNCHRONIZED 120-SECOND MASTER TIMER LOOP
// ============================================================
function getRemainingSeconds() {
  const t = state.arena.timer;
  if (!t) return 120;
  if (t.status === "running") {
    const elapsedSec = (nowSyncedMs() - t.startedAtMs) / 1000;
    return Math.max(0, t.remainingSec - elapsedSec);
  }
  return Math.max(0, Number(t.remainingSec ?? t.durationSec ?? 120));
}

function formatClock(sec) {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, "0")}:${String(wholeSec).padStart(2, "0")}.${tenths}`;
}

setInterval(() => {
  const rem = getRemainingSeconds();
  const clockEl = document.getElementById("masterClock");
  const stateEl = document.getElementById("clockStateText");
  clockEl.textContent = formatClock(rem);
  clockEl.classList.toggle("urgent", rem > 0 && rem <= 15);

  const st = state.arena.timer.status;
  if (st === "running" && rem <= 0) {
    state.arena.timer.status = "ended";
    state.arena.timer.remainingSec = 0;
    stateEl.textContent = "TIME'S UP • ROUND COMPLETE";
    playBuzzerTone("B");
    if (staffUnlocked) {
      patchPath("arena/timer", { status: "ended", remainingSec: 0 });
    }
  } else if (st === "running") {
    stateEl.textContent = "LIVE COUNTDOWN • ALL ZONES ACTIVE";
  } else if (st === "paused") {
    stateEl.textContent = "PAUSED BY REFEREE";
  } else if (st === "ended") {
    stateEl.textContent = "TIME'S UP • ROUND COMPLETE";
  } else {
    stateEl.textContent = "READY • 120 SECONDS";
  }
}, 100);

// ============================================================
// UI RENDERING
// ============================================================
function getRankedSquads() {
  return Object.values(state.squads || {})
    .filter((s) => typeof s.bestScore === "number")
    .sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      return (a.bestTiebreakSec ?? 999) - (b.bestTiebreakSec ?? 999);
    });
}

function renderAll() {
  document.getElementById("tickerText").textContent = state.config.tickerMessage;
  document.getElementById("configTickerInput").value = state.config.tickerMessage;

  const squadA = state.squads[state.arena.teamAId];
  const squadB = state.squads[state.arena.teamBId];

  // Arena Hero
  document.getElementById("arenaMatchLabel").textContent = `${state.arena.stage} • MATCH #${state.arena.matchNum}`;
  const sunsetBadge = document.getElementById("sunsetBadge");
  if (state.arena.sunsetZone && state.arena.sunsetZone !== "None") {
    sunsetBadge.classList.remove("hidden");
    sunsetBadge.textContent = `🌅 SUNSET 2X: ${state.arena.sunsetZone.toUpperCase()}`;
  } else {
    sunsetBadge.classList.add("hidden");
  }

  document.getElementById("heroTeamAName").textContent = squadA ? `${squadA.name} (${squadA.id})` : "Awaiting Squad A";
  document.getElementById("heroTeamAMembers").textContent = squadA
    ? squadA.players.map((p) => `${p.role}: ${p.name}`).join(" • ")
    : "Z1 Reflex • Z2 Runner • Z3 Decoder";
  document.getElementById("heroTeamAPower").textContent = squadA?.powerUp || "No Power-Up";

  document.getElementById("heroTeamBName").textContent = squadB ? `${squadB.name} (${squadB.id})` : "Awaiting Squad B";
  document.getElementById("heroTeamBMembers").textContent = squadB
    ? squadB.players.map((p) => `${p.role}: ${p.name}`).join(" • ")
    : "Z1 Reflex • Z2 Runner • Z3 Decoder";
  document.getElementById("heroTeamBPower").textContent = squadB?.powerUp || "No Power-Up";

  // Sync live Z1 inputs into scoring & hero preview
  const z1A = state.arena.liveZ1?.A || { correct: 0, wrong: 0, steal: 0 };
  const z1B = state.arena.liveZ1?.B || { correct: 0, wrong: 0, steal: 0 };
  document.getElementById("a_z1_correct").value = z1A.correct;
  document.getElementById("a_z1_wrong").value = z1A.wrong;
  document.getElementById("a_z1_steal").value = z1A.steal;
  document.getElementById("b_z1_correct").value = z1B.correct;
  document.getElementById("b_z1_wrong").value = z1B.wrong;
  document.getElementById("b_z1_steal").value = z1B.steal;

  const mult = state.arena.sunsetZone === "Zone 1" ? 2 : 1;
  const livePtsA = (z1A.correct * 15 + z1A.wrong * -5 + z1A.steal * 10) * mult;
  const livePtsB = (z1B.correct * 15 + z1B.wrong * -5 + z1B.steal * 10) * mult;
  document.getElementById("heroTeamAScore").textContent = `${livePtsA} Z1 pts`;
  document.getElementById("heroTeamBScore").textContent = `${livePtsB} Z1 pts`;

  // Buzzer Terminal
  document.getElementById("padATeam").textContent = squadA ? squadA.name : "Lane A Squad";
  document.getElementById("padBTeam").textContent = squadB ? squadB.name : "Lane B Squad";
  const bz = state.arena.buzzer;
  const padA = document.getElementById("buzzBtnA");
  const padB = document.getElementById("buzzBtnB");
  const bzBanner = document.getElementById("buzzerWinnerBanner");
  const bzLockStatus = document.getElementById("buzzerLockStatus");

  padA.classList.remove("locked-out", "winner-pad");
  padB.classList.remove("locked-out", "winner-pad");

  if (bz && bz.winnerSide) {
    bzBanner.classList.remove("hidden");
    bzLockStatus.textContent = `LOCKED — LANE ${bz.winnerSide} FIRST!`;
    document.getElementById("buzzerWinnerText").textContent = `🔔 LANE ${bz.winnerSide} (${bz.winnerName}) BUZZED FIRST!`;
    document.getElementById("buzzerTimestampText").textContent = `Locked at ${new Date(bz.buzzedAtMs).toLocaleTimeString()}`;
    if (bz.winnerSide === "A") {
      padA.classList.add("winner-pad");
      padB.classList.add("locked-out");
    } else {
      padB.classList.add("winner-pad");
      padA.classList.add("locked-out");
    }
  } else {
    bzBanner.classList.add("hidden");
    bzLockStatus.textContent = "OPEN — READY FOR BUZZ";
  }

  // Queue & Pool Lists
  const queued = Object.values(state.squads || {})
    .filter((s) => s.status === "Queued")
    .sort((a, b) => (a.queueOrder || 0) - (b.queueOrder || 0));
  document.getElementById("queueCountBadge").textContent = `${queued.length} Squads`;
  const pubQueueEl = document.getElementById("publicQueueList");
  pubQueueEl.innerHTML = queued.length
    ? queued
        .map(
          (s, idx) => `
      <div class="item-row">
        <div>
          <h4>#${idx + 1} • ${escapeHtml(s.name)} <span class="badge-info">${s.id}</span></h4>
          <p>${s.players.map((p) => `${p.role}: ${escapeHtml(p.name)}`).join(" | ")}</p>
        </div>
        <span class="chip">${escapeHtml(s.powerUp)}</span>
      </div>`
        )
        .join("")
    : `<p class="muted">No squads currently waiting in the active queue.</p>`;

  const poolEntries = Object.values(state.pool || {}).sort((a, b) => a.createdAt - b.createdAt);
  document.getElementById("poolCountBadge").textContent = `${poolEntries.length} Waiting`;
  const renderPoolItem = (e, allowRemove) => `
    <div class="item-row">
      <div>
        <h4>${e.players.length === 2 ? "👥 Duo (2/3)" : "🧍 Solo (1/3)"} • ${e.players.map((p) => escapeHtml(p.name)).join(" & ")}</h4>
        <p>${escapeHtml(e.channel)} • Needs ${3 - e.players.length} more player(s) to auto-form Trio</p>
      </div>
      ${allowRemove ? `<button class="btn btn-danger btn-sm" data-del-pool="${e.poolId}" type="button">Remove</button>` : ""}
    </div>`;

  document.getElementById("publicPoolList").innerHTML = poolEntries.length
    ? poolEntries.map((e) => renderPoolItem(e, false)).join("")
    : `<p class="muted">Matchmaking pool is currently empty — all solos &amp; duos have been paired into Trios!</p>`;

  document.getElementById("staffPoolList").innerHTML = poolEntries.length
    ? poolEntries.map((e) => renderPoolItem(e, true)).join("")
    : `<p class="muted">No unmatched solos or duos waiting.</p>`;

  // Pre-Registered Check-In List
  const filterQ = (document.getElementById("checkinFilterInput").value || "").toLowerCase().trim();
  const preRegs = Object.values(state.squads || {}).filter(
    (s) =>
      s.status === "Pre-Registered" &&
      (!filterQ ||
        s.name.toLowerCase().includes(filterQ) ||
        s.id.toLowerCase().includes(filterQ) ||
        s.players.some((p) => p.name.toLowerCase().includes(filterQ) || p.gucId.toLowerCase().includes(filterQ)))
  );
  document.getElementById("preRegCountBadge").textContent = `${preRegs.length} Pending`;
  document.getElementById("preRegList").innerHTML = preRegs.length
    ? preRegs
        .map(
          (s) => `
      <div class="item-row">
        <div>
          <h4>${escapeHtml(s.name)} <span class="badge-warn">${s.id}</span></h4>
          <p>${s.players.map((p) => `${escapeHtml(p.name)} (${escapeHtml(p.gucId)})`).join(" • ")}</p>
        </div>
        <button class="btn btn-success btn-sm" data-checkin="${s.id}" type="button">✅ Check In &amp; Queue</button>
      </div>`
        )
        .join("")
    : `<p class="muted">No pre-registered squads awaiting check-in.</p>`;

  // All Squads Table (Staff)
  const allSquads = Object.values(state.squads || {});
  document.getElementById("allSquadsCountBadge").textContent = `${allSquads.length} Total`;
  document.getElementById("allSquadsBody").innerHTML = allSquads.length
    ? allSquads
        .map(
          (s) => `
      <tr>
        <td><strong>${s.id}</strong></td>
        <td>${escapeHtml(s.name)}</td>
        <td>${s.players.map((p) => `${p.role}: ${escapeHtml(p.name)}`).join("<br>")}</td>
        <td>${escapeHtml(s.channel)}</td>
        <td>${escapeHtml(s.powerUp)}</td>
        <td><span class="badge-info">${escapeHtml(s.status)}</span></td>
        <td>
          <div class="btn-group-wrap">
            ${s.status !== "Queued" ? `<button class="btn btn-success btn-sm" data-checkin="${s.id}" type="button">Queue</button>` : ""}
            <button class="btn btn-danger btn-sm" data-del-squad="${s.id}" type="button">Delete</button>
          </div>
        </td>
      </tr>`
        )
        .join("")
    : `<tr><td colspan="7" class="muted">No squads registered yet.</td></tr>`;

  // Staff Team A / B Selectors
  const selA = document.getElementById("selectTeamA");
  const selB = document.getElementById("selectTeamB");
  const optionsHtml =
    `<option value="">-- Select 3-Player Squad --</option>` +
    allSquads
      .map((s) => `<option value="${s.id}">${s.id} — ${escapeHtml(s.name)} [${s.status}]</option>`)
      .join("");
  selA.innerHTML = optionsHtml;
  selB.innerHTML = optionsHtml;
  selA.value = state.arena.teamAId || "";
  selB.value = state.arena.teamBId || "";

  document.getElementById("sunsetZoneSelect").value = state.arena.sunsetZone || "None";
  document.getElementById("matchStageSelect").value = state.arena.stage || "QUALIFIER";
  document.getElementById("scoringSunsetNote").textContent = `Sunset Zone: ${state.arena.sunsetZone || "None"}`;
  document.getElementById("qz1NameA").textContent = squadA ? squadA.name : "Team A";
  document.getElementById("qz1NameB").textContent = squadB ? squadB.name : "Team B";
  document.getElementById("scNameA").textContent = squadA ? `${squadA.name} (${squadA.id})` : "Team A";
  document.getElementById("scNameB").textContent = squadB ? `${squadB.name} (${squadB.id})` : "Team B";

  // Leaderboard
  const ranked = getRankedSquads();
  document.getElementById("rankedCountBadge").textContent = `${ranked.length} Scored Squads`;
  document.getElementById("leaderboardBody").innerHTML = ranked.length
    ? ranked
        .map((s, idx) => {
          const b = s.bestBreakdown || {};
          return `
        <tr class="${idx < 4 ? "top4-row" : ""}">
          <td><strong>#${idx + 1} ${idx < 4 ? "⭐" : ""}</strong></td>
          <td><strong>${escapeHtml(s.name)}</strong> <small class="muted">(${s.id})</small></td>
          <td>${s.players.map((p) => escapeHtml(p.name)).join(", ")}</td>
          <td>${b.z1 ?? "-"}</td>
          <td>${b.z2 ?? "-"}</td>
          <td>${b.z3 ?? "-"}</td>
          <td>+${b.winBonus ?? 0}</td>
          <td><strong>${s.bestScore}</strong></td>
          <td>${s.bestTiebreakSec}s</td>
        </tr>`;
        })
        .join("")
    : `<tr><td colspan="9" class="muted">No completed matches scored yet. Top 4 squads advance to Thursday Dec 17 Finals.</td></tr>`;

  // Finals Bracket
  const f = state.finale;
  for (const slot of ["SF1_A", "SF1_B", "SF2_A", "SF2_B", "FINAL_A", "FINAL_B"]) {
    document.getElementById(`b_${slot}_name`).textContent = f[slot]?.name || "TBD";
    document.getElementById(`b_${slot}_score`).textContent = f[slot]?.score ?? 0;
    const inpName = document.getElementById(`f_${slot}_name`);
    const inpScore = document.getElementById(`f_${slot}_score`);
    if (document.activeElement !== inpName) inpName.value = f[slot]?.name || "";
    if (document.activeElement !== inpScore) inpScore.value = f[slot]?.score ?? 0;
  }

  const champBanner = document.getElementById("championBanner");
  const fa = Number(f.FINAL_A?.score || 0);
  const fb = Number(f.FINAL_B?.score || 0);
  if (fa > 0 || fb > 0) {
    champBanner.classList.remove("hidden");
    document.getElementById("championName").textContent =
      fa >= fb ? f.FINAL_A.name : f.FINAL_B.name;
  } else {
    champBanner.classList.add("hidden");
  }

  recalculateScorePreview();
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ============================================================
// EVENT WIRING (ALL BUTTONS & FORMS)
// ============================================================
function bindEvents() {
  // Top Primary Navigation
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view-section").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.view).classList.add("active");
    });
  });

  // Public Subtabs
  document.querySelectorAll(".subtab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".subtab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".subtab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.subtab).classList.add("active");
    });
  });

  // Staff Subtabs
  document.querySelectorAll(".staff-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".staff-tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".staff-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.stafftab).classList.add("active");
    });
  });

  // Dynamic Registration Form (1, 2, or 3 players max — NO Player 4)
  const regSize = document.getElementById("regSize");
  const updateRegFields = () => {
    const size = Number(regSize.value);
    document.getElementById("player2Box").classList.toggle("hidden", size < 2);
    document.getElementById("player3Box").classList.toggle("hidden", size < 3);
    document.getElementById("p2Name").required = size >= 2;
    document.getElementById("p2GucId").required = size >= 2;
    document.getElementById("p3Name").required = size >= 3;
    document.getElementById("p3GucId").required = size >= 3;
  };
  regSize.addEventListener("change", updateRegFields);
  updateRegFields();

  // Registration Form Submit
  document.getElementById("registrationForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const size = Number(document.getElementById("regSize").value);
    const channel = document.getElementById("regChannel").value;
    const squadName = document.getElementById("regSquadName").value.trim();
    const contact = document.getElementById("regContact").value.trim();
    const powerUp = document.getElementById("regPowerUp").value;

    const players = [
      {
        name: document.getElementById("p1Name").value.trim(),
        gucId: document.getElementById("p1GucId").value.trim(),
        major: document.getElementById("p1Major").value.trim()
      }
    ];
    if (size >= 2) {
      players.push({
        name: document.getElementById("p2Name").value.trim(),
        gucId: document.getElementById("p2GucId").value.trim(),
        major: document.getElementById("p2Major").value.trim()
      });
    }
    if (size >= 3) {
      players.push({
        name: document.getElementById("p3Name").value.trim(),
        gucId: document.getElementById("p3GucId").value.trim(),
        major: document.getElementById("p3Major").value.trim()
      });
    }

    const fb = document.getElementById("regFeedback");
    fb.classList.remove("hidden");

    if (size === 3) {
      const sq = buildAutoTrioSquad(squadName || `${players[0].name.split(" ")[0]}'s Squad`, players, contact, channel, powerUp);
      state.squads[sq.id] = sq;
      await commitPath(`squads/${sq.id}`, sq);
      fb.textContent =
        channel === "Walk-In"
          ? `✅ Registered & Checked In! Squad ${sq.name} (${sq.id}) is now in the Live Arena Queue.`
          : `🎟️ Pre-Registered! Squad ${sq.name} (${sq.id}) is saved. Visit the Social Hub Check-In Desk on Wed Dec 16 to enter the queue.`;
    } else {
      const poolId = `POOL-${Date.now()}`;
      state.pool[poolId] = {
        poolId,
        preferredName: squadName,
        players,
        contact,
        channel,
        powerUp,
        createdAt: Date.now()
      };
      const formed = tryAutoPairPool();
      await update(ref(db, "winterShowdown"), { squads: state.squads, pool: state.pool }).catch(() => saveLocalState());
      renderAll();

      if (formed.length > 0) {
        fb.textContent = `🎉 Auto-Matched into a 3-Player Trio! Squad ${formed[0].name} (${formed[0].id}) has been formed with ${formed[0].players.map((p) => p.name).join(", ")}.`;
      } else {
        fb.textContent = `🧩 Added to Auto-Matchmaking Pool! As soon as ${3 - size} more player(s) register, your 3-player Trio squad will form automatically.`;
      }
    }

    e.target.reset();
    updateRegFields();
  });

  // Public Search
  const runPublicSearch = () => {
    const q = document.getElementById("publicSearchInput").value.trim().toLowerCase();
    const out = document.getElementById("publicSearchResults");
    if (!q) {
      out.innerHTML = "";
      return;
    }
    const matches = Object.values(state.squads || {}).filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.players.some((p) => p.name.toLowerCase().includes(q) || p.gucId.toLowerCase().includes(q))
    );
    out.innerHTML = matches.length
      ? matches
          .map(
            (s) => `
        <div class="item-row mt-8">
          <div>
            <h4>${escapeHtml(s.name)} <span class="badge-info">${s.id}</span></h4>
            <p>${s.players.map((p) => `${p.role}: ${escapeHtml(p.name)} (${escapeHtml(p.gucId)})`).join(" • ")}</p>
          </div>
          <span class="badge-warn">${escapeHtml(s.status)}</span>
        </div>`
          )
          .join("")
      : `<p class="muted mt-8">No matching trio found yet. If you registered as Solo/Duo, check the Matchmaking Pool tab!</p>`;
  };
  document.getElementById("publicSearchBtn").addEventListener("click", runPublicSearch);
  document.getElementById("publicSearchInput").addEventListener("input", runPublicSearch);

  // Live 1v1 Buzzer Pads (Atomic Transaction Lockout)
  const triggerBuzz = async (side) => {
    const squad = side === "A" ? state.squads[state.arena.teamAId] : state.squads[state.arena.teamBId];
    const teamName = squad ? squad.name : `Team ${side}`;

    if (db) {
      await runTransaction(ref(db, "winterShowdown/arena/buzzer"), (current) => {
        if (current && current.winnerSide) return; // Already locked by first buzzer!
        return {
          winnerSide: side,
          winnerName: teamName,
          buzzedAtMs: nowSyncedMs()
        };
      });
    } else {
      if (state.arena.buzzer.winnerSide) return;
      state.arena.buzzer = {
        winnerSide: side,
        winnerName: teamName,
        buzzedAtMs: nowSyncedMs()
      };
      saveLocalState();
      handleBuzzerAlertSideEffects();
      renderAll();
    }
  };

  document.getElementById("buzzBtnA").addEventListener("click", () => triggerBuzz("A"));
  document.getElementById("buzzBtnB").addEventListener("click", () => triggerBuzz("B"));
  document.getElementById("buzzerResetBtn").addEventListener("click", async () => {
    state.arena.buzzer = { winnerSide: "", winnerName: "", buzzedAtMs: 0 };
    await commitPath("arena/buzzer", state.arena.buzzer);
  });
  document.getElementById("buzzerTestSoundBtn").addEventListener("click", () => playBuzzerTone("A"));

  // Staff PIN Unlock / Lock
  document.getElementById("staffUnlockBtn").addEventListener("click", () => {
    const entered = document.getElementById("staffPinInput").value.trim();
    if (entered === String(state.config.staffPin || "2026")) {
      staffUnlocked = true;
      document.getElementById("staffPinGate").classList.add("hidden");
      document.getElementById("staffConsole").classList.remove("hidden");
      document.getElementById("pinErrorMsg").classList.add("hidden");
      renderAll();
    } else {
      document.getElementById("pinErrorMsg").classList.remove("hidden");
    }
  });

  document.getElementById("staffLockBtn").addEventListener("click", () => {
    staffUnlocked = false;
    document.getElementById("staffConsole").classList.add("hidden");
    document.getElementById("staffPinGate").classList.remove("hidden");
    document.getElementById("staffPinInput").value = "";
  });

  // Master 120s Timer Controls
  document.getElementById("timerStartBtn").addEventListener("click", async () => {
    const rem = getRemainingSeconds() > 0 ? getRemainingSeconds() : state.config.roundDurationSec;
    state.arena.timer = {
      status: "running",
      durationSec: state.config.roundDurationSec,
      startedAtMs: nowSyncedMs(),
      remainingSec: rem
    };
    await commitPath("arena/timer", state.arena.timer);
  });

  document.getElementById("timerPauseBtn").addEventListener("click", async () => {
    if (state.arena.timer.status !== "running") return;
    const rem = getRemainingSeconds();
    state.arena.timer = {
      ...state.arena.timer,
      status: "paused",
      remainingSec: rem
    };
    await commitPath("arena/timer", state.arena.timer);
  });

  document.getElementById("timerResetBtn").addEventListener("click", async () => {
    state.arena.timer = {
      status: "idle",
      durationSec: state.config.roundDurationSec,
      startedAtMs: 0,
      remainingSec: state.config.roundDurationSec
    };
    await commitPath("arena/timer", state.arena.timer);
  });

  // Sunset Zone & Match Stage
  document.getElementById("sunsetZoneSelect").addEventListener("change", async (e) => {
    state.arena.sunsetZone = e.target.value;
    await patchPath("arena", { sunsetZone: e.target.value });
  });
  document.getElementById("matchStageSelect").addEventListener("change", async (e) => {
    state.arena.stage = e.target.value;
    await patchPath("arena", { stage: e.target.value });
  });

  // Auto-Load Next 2 Squads from Queue
  document.getElementById("autoLoadNextBtn").addEventListener("click", () => {
    const queued = Object.values(state.squads || {})
      .filter((s) => s.status === "Queued")
      .sort((a, b) => (a.queueOrder || 0) - (b.queueOrder || 0));
    if (queued[0]) document.getElementById("selectTeamA").value = queued[0].id;
    if (queued[1]) document.getElementById("selectTeamB").value = queued[1].id;
  });

  document.getElementById("setArenaMatchBtn").addEventListener("click", async () => {
    const idA = document.getElementById("selectTeamA").value;
    const idB = document.getElementById("selectTeamB").value;
    state.arena.teamAId = idA;
    state.arena.teamBId = idB;
    state.arena.liveZ1 = {
      A: { correct: 0, wrong: 0, steal: 0 },
      B: { correct: 0, wrong: 0, steal: 0 }
    };
    state.arena.buzzer = { winnerSide: "", winnerName: "", buzzedAtMs: 0 };
    state.arena.timer = {
      status: "idle",
      durationSec: state.config.roundDurationSec,
      startedAtMs: 0,
      remainingSec: state.config.roundDurationSec
    };
    await commitPath("arena", state.arena);
  });

  // Quick Zone 1 Referee Buttons
  document.querySelectorAll("[data-z1]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [side, kind] = btn.dataset.z1.split(":");
      state.arena.liveZ1[side][kind] = (state.arena.liveZ1[side][kind] || 0) + 1;
      await commitPath(`arena/liveZ1/${side}`, state.arena.liveZ1[side]);
    });
  });

  // Delegated Check-In, Delete Squad, Delete Pool Item
  document.body.addEventListener("click", async (e) => {
    const checkinId = e.target.dataset?.checkin;
    if (checkinId && state.squads[checkinId]) {
      state.squads[checkinId].status = "Queued";
      state.squads[checkinId].queueOrder = Date.now();
      await patchPath(`squads/${checkinId}`, { status: "Queued", queueOrder: Date.now() });
      return;
    }

    const delSquadId = e.target.dataset?.delSquad;
    if (delSquadId && state.squads[delSquadId]) {
      delete state.squads[delSquadId];
      await commitPath("squads", state.squads);
      return;
    }

    const delPoolId = e.target.dataset?.delPool;
    if (delPoolId && state.pool[delPoolId]) {
      delete state.pool[delPoolId];
      await commitPath("pool", state.pool);
    }
  });

  document.getElementById("checkinFilterInput").addEventListener("input", renderAll);
  document.getElementById("forcePairBtn").addEventListener("click", async () => {
    tryAutoPairPool();
    await commitPath("", state);
  });

  // Live Score Preview Listeners
  [
    "a_z1_correct", "a_z1_wrong", "a_z1_steal", "a_z2_done", "a_z2_rem", "a_z2_faults", "a_z2_first",
    "a_z3_digits", "a_z3_rem", "a_z3_wrong", "a_z3_first",
    "b_z1_correct", "b_z1_wrong", "b_z1_steal", "b_z2_done", "b_z2_rem", "b_z2_faults", "b_z2_first",
    "b_z3_digits", "b_z3_rem", "b_z3_wrong", "b_z3_first"
  ].forEach((id) => {
    document.getElementById(id).addEventListener("input", recalculateScorePreview);
    document.getElementById(id).addEventListener("change", recalculateScorePreview);
  });

  // Commit Official Match Score
  document.getElementById("commitMatchScoreBtn").addEventListener("click", async () => {
    const idA = state.arena.teamAId;
    const idB = state.arena.teamBId;
    const fb = document.getElementById("scoreFeedback");
    if (!idA && !idB) {
      fb.classList.remove("hidden");
      fb.textContent = "⚠️ Select at least one squad in Lane A or Lane B before committing scores.";
      return;
    }

    const { resA, resB, winA, winB } = recalculateScorePreview();
    const totalA = resA.subtotal + winA;
    const totalB = resB.subtotal + winB;

    if (idA && state.squads[idA]) {
      const sqA = state.squads[idA];
      sqA.status = "Completed";
      if (sqA.bestScore === null || totalA > sqA.bestScore) {
        sqA.bestScore = totalA;
        sqA.bestTiebreakSec = resA.tiebreakSec;
        sqA.bestBreakdown = { z1: resA.z1Final, z2: resA.z2Final, z3: resA.z3Final, winBonus: winA };
      }
    }

    if (idB && state.squads[idB]) {
      const sqB = state.squads[idB];
      sqB.status = "Completed";
      if (sqB.bestScore === null || totalB > sqB.bestScore) {
        sqB.bestScore = totalB;
        sqB.bestTiebreakSec = resB.tiebreakSec;
        sqB.bestBreakdown = { z1: resB.z1Final, z2: resB.z2Final, z3: resB.z3Final, winBonus: winB };
      }
    }

    const mId = `M-${state.arena.matchNum}`;
    state.matches[mId] = {
      matchNum: state.arena.matchNum,
      stage: state.arena.stage,
      sunsetZone: state.arena.sunsetZone,
      teamAId: idA,
      totalA,
      teamBId: idB,
      totalB,
      recordedAt: Date.now()
    };
    state.arena.matchNum += 1;

    await commitPath("", state);
    fb.classList.remove("hidden");
    fb.textContent = `✅ Match #${state.arena.matchNum - 1} logged! Leaderboard & Top 4 standings updated across all devices.`;
  });

  document.getElementById("clearScoreInputsBtn").addEventListener("click", () => {
    ["a_z1_correct", "a_z1_wrong", "a_z1_steal", "a_z2_rem", "a_z2_faults", "a_z3_digits", "a_z3_rem", "a_z3_wrong",
     "b_z1_correct", "b_z1_wrong", "b_z1_steal", "b_z2_rem", "b_z2_faults", "b_z3_digits", "b_z3_rem", "b_z3_wrong"].forEach((id) => {
      document.getElementById(id).value = 0;
    });
    ["a_z2_done", "b_z2_done"].forEach((id) => (document.getElementById(id).value = "0"));
    ["a_z2_first", "a_z3_first", "b_z2_first", "b_z3_first"].forEach((id) => (document.getElementById(id).checked = false));
    recalculateScorePreview();
  });

  // Top 4 Finals Controls
  document.getElementById("seedTop4Btn").addEventListener("click", async () => {
    const top4 = getRankedSquads().slice(0, 4);
    state.finale.SF1_A.name = top4[0] ? `${top4[0].name} (${top4[0].id})` : "TBD (#1)";
    state.finale.SF1_B.name = top4[3] ? `${top4[3].name} (${top4[3].id})` : "TBD (#4)";
    state.finale.SF2_A.name = top4[1] ? `${top4[1].name} (${top4[1].id})` : "TBD (#2)";
    state.finale.SF2_B.name = top4[2] ? `${top4[2].name} (${top4[2].id})` : "TBD (#3)";
    await commitPath("finale", state.finale);
  });

  document.getElementById("saveBracketBtn").addEventListener("click", async () => {
    for (const slot of ["SF1_A", "SF1_B", "SF2_A", "SF2_B", "FINAL_A", "FINAL_B"]) {
      state.finale[slot].name = document.getElementById(`f_${slot}_name`).value.trim();
      state.finale[slot].score = Number(document.getElementById(`f_${slot}_score`).value || 0);
    }
    await commitPath("finale", state.finale);
  });

  // Ticker & Sample Data
  document.getElementById("saveTickerBtn").addEventListener("click", async () => {
    state.config.tickerMessage = document.getElementById("configTickerInput").value.trim();
    await commitPath("config/tickerMessage", state.config.tickerMessage);
  });

  document.getElementById("loadDemoDataBtn").addEventListener("click", async () => {
    const s1 = buildAutoTrioSquad(
      "Volt Vikings",
      [
        { name: "Omar Khaled", gucId: "64-1012", major: "Mechatronics" },
        { name: "Nourhan Tarek", gucId: "67-2204", major: "Computer Science" },
        { name: "Youssef Adel", gucId: "70-3319", major: "Networks" }
      ],
      "01011112222",
      "Pre-Registered",
      "Booth Head-Start Token (+10s Z3)"
    );
    s1.status = "Queued";

    const s2 = buildAutoTrioSquad(
      "Cache Money",
      [
        { name: "Salma Hany", gucId: "64-4410", major: "BI" },
        { name: "Karim Ashraf", gucId: "67-5521", major: "Embedded" },
        { name: "Mariam Nabil", gucId: "70-6632", major: "Electronics" }
      ],
      "01033334444",
      "Walk-In",
      "Sponsor Freeze Card (+15s Z3)"
    );
    s2.status = "Queued";

    const s3 = buildAutoTrioSquad(
      "Binary Blizzard",
      [
        { name: "Ziad Mahmoud", gucId: "64-7712", major: "DMET" },
        { name: "Farida Sherif", gucId: "67-8813", major: "Applied Arts" },
        { name: "Ali Mostafa", gucId: "70-9914", major: "Mechatronics" }
      ],
      "01055556666",
      "Pre-Registered",
      "None"
    );

    state.squads[s1.id] = s1;
    state.squads[s2.id] = s2;
    state.squads[s3.id] = s3;
    state.arena.teamAId = s1.id;
    state.arena.teamBId = s2.id;
    await commitPath("", state);
  });

  document.getElementById("exportJsonBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `winter-showdown-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("resetAllDataBtn").addEventListener("click", async () => {
    state = createInitialState();
    await commitPath("", state);
  });

  // Firebase Modal Handlers
  const openModal = () => {
    const current = getActiveFirebaseConfig();
    if (isValidFirebaseConfig(current)) {
      document.getElementById("firebaseConfigTextarea").value = JSON.stringify(current, null, 2);
    }
    document.getElementById("firebaseModal").classList.remove("hidden");
  };
  document.getElementById("connectionPill").addEventListener("click", openModal);
  document.getElementById("openFirebaseModalBtn").addEventListener("click", openModal);
  document.getElementById("closeFirebaseModalBtn").addEventListener("click", () => {
    document.getElementById("firebaseModal").classList.add("hidden");
  });

  document.getElementById("saveFirebaseConfigBtn").addEventListener("click", async () => {
    const raw = document.getElementById("firebaseConfigTextarea").value.trim();
    try {
      // Allow pasting either strict JSON or JS object literal from Firebase Console
      const normalized = raw
        .replace(/const\s+firebaseConfig\s*=\s*/i, "")
        .replace(/;$/, "")
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
      const parsed = JSON.parse(normalized);
      if (!parsed.databaseURL) {
        alert("Please include 'databaseURL' from your Firebase Realtime Database.");
        return;
      }
      localStorage.setItem(FB_OVERRIDE_KEY, JSON.stringify(parsed));
      document.getElementById("firebaseModal").classList.add("hidden");
      await initBackend();
    } catch (err) {
      alert("Could not parse Firebase config. Make sure you paste the { apiKey, databaseURL, projectId, ... } block.");
    }
  });

  document.getElementById("clearFirebaseConfigBtn").addEventListener("click", async () => {
    localStorage.removeItem(FB_OVERRIDE_KEY);
    document.getElementById("firebaseModal").classList.add("hidden");
    await initBackend();
  });
}

bindEvents();
initBackend();
