// ============================================================================
// IEEE GUC — WINTER SHOWDOWN COMMAND CENTER (Firebase Realtime Database App)
// Pure Client-Side Static App for GitHub Pages (Zero Google Apps Script)
// ============================================================================

const DEFAULT_CONFIG = {
  eventTitle: "WINTER SHOWDOWN — IEEE GUC",
  venue: "Social Hub (GUC Campus)",
  tickerMessage: "WINTER SHOWDOWN AT SOCIAL HUB • Register your 3-player squad now! Top 4 qualify for Thursday Finals.",
  roundDurationSec: 120,
  staffPin: "2026",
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
  matchWinBonusPts: 25,
  soloBenchmarkPts: 180
};

const DEFAULT_TIMELINE = [
  { id: "TL-01", day: "Day 1 — Wed Dec 16", timeWindow: "2:00 PM – 3:15 PM", title: "Arena Load-In & Technical Sync", description: "Set up 3 zones, tape Lane A & B, connect PA speakers, screen, and digital buzzers.", status: "Completed" },
  { id: "TL-02", day: "Day 1 — Wed Dec 16", timeWindow: "3:15 PM – 3:30 PM", title: "Doors Open & Walk-In Check-In", description: "Open registration desk for pre-registered trios and on-site walk-in squads.", status: "LIVE NOW" },
  { id: "TL-03", day: "Day 1 — Wed Dec 16", timeWindow: "3:30 PM – 6:30 PM", title: "Open Qualifying Rounds (Wave 1)", description: "Continuous 120-second 1v1 matches across Zones 1, 2 & 3 with live leaderboard updates.", status: "Upcoming" },
  { id: "TL-04", day: "Day 1 — Wed Dec 16", timeWindow: "6:30 PM – 7:30 PM", title: "Sunset 2x Bonus Hour", description: "Double points active on the featured Sunset Zone before Day 1 wrap-up.", status: "Upcoming" },
  { id: "TL-05", day: "Day 1 — Wed Dec 16", timeWindow: "7:30 PM – 8:00 PM", title: "Day 1 Standings Lock & Wrap", description: "Publish overnight Top 15 standings and secure arena props.", status: "Upcoming" },
  { id: "TL-06", day: "Day 2 — Thu Dec 17", timeWindow: "3:00 PM – 3:30 PM", title: "Overflow Qualifiers", description: "Final qualifying runs before locking the Top 4 finalists.", status: "Upcoming" },
  { id: "TL-07", day: "Day 2 — Thu Dec 17", timeWindow: "3:30 PM – 4:15 PM", title: "Top 4 Sudden-Death Semifinals", description: "Seed #1 vs Seed #4 and Seed #2 vs Seed #3 120-second battles.", status: "Upcoming" },
  { id: "TL-08", day: "Day 2 — Thu Dec 17", timeWindow: "4:15 PM – 4:45 PM", title: "Championship Grand Final", description: "Semifinal winners clash for the Winter Showdown Crown.", status: "Upcoming" },
  { id: "TL-09", day: "Day 2 — Thu Dec 17", timeWindow: "4:45 PM – 5:00 PM", title: "Awards & Podium Photos", description: "1st, 2nd & 3rd Place awards ceremony.", status: "Upcoming" },
  { id: "TL-10", day: "Day 2 — Thu Dec 17", timeWindow: "5:00 PM – 5:15 PM", title: "HARD VENUE CUTOFF & TEARDOWN", description: "Clear stage platform, fold-out tables, cones, and equipment before 5:15 PM.", status: "Upcoming" }
];

const DEFAULT_FINALE = {
  SF1_A: { slotId: "SF1_A", stage: "Semifinal 1", seedLabel: "Seed #1", squadName: "TBD", score: 0 },
  SF1_B: { slotId: "SF1_B", stage: "Semifinal 1", seedLabel: "Seed #4", squadName: "TBD", score: 0 },
  SF2_A: { slotId: "SF2_A", stage: "Semifinal 2", seedLabel: "Seed #2", squadName: "TBD", score: 0 },
  SF2_B: { slotId: "SF2_B", stage: "Semifinal 2", seedLabel: "Seed #3", squadName: "TBD", score: 0 },
  FINAL_A: { slotId: "FINAL_A", stage: "Grand Final", seedLabel: "SF1 Winner", squadName: "TBD", score: 0 },
  FINAL_B: { slotId: "FINAL_B", stage: "Grand Final", seedLabel: "SF2 Winner", squadName: "TBD", score: 0 }
};

const DEFAULT_LIVE_ARENA = {
  matchNum: 1,
  sideAId: "",
  sideAName: "Waiting for Match",
  sideAMembers: "Lane A",
  sideAPowerUp: "None",
  sideBId: "",
  sideBName: "Open Slot",
  sideBMembers: "Lane B",
  sideBPowerUp: "None",
  sunsetZone: "None",
  timerState: "STOPPED", // STOPPED | RUNNING | PAUSED
  durationSec: 120,
  startedAt: 0,
  pausedRemainingSec: 120,
  buzzerWinner: "", // "" | "A" | "B"
  buzzerTimestamp: 0,
  refZ1A: { correct: 0, wrong: 0, steal: 0 },
  refZ1B: { correct: 0, wrong: 0, steal: 0 },
  refZ2A: { done: "No", sec: 0, first: "No" },
  refZ2B: { done: "No", sec: 0, first: "No" },
  refZ3A: { digits: 0, sec: 0, first: "No" },
  refZ3B: { digits: 0, sec: 0, first: "No" }
};

// Application State
let state = {
  config: { ...DEFAULT_CONFIG },
  squads: {},
  matchmakingPool: {},
  matches: {},
  timeline: [...DEFAULT_TIMELINE],
  finale: { ...DEFAULT_FINALE },
  liveArena: { ...DEFAULT_LIVE_ARENA }
};

let db = null;
let useFirebase = false;
let serverOffsetMs = 0;
let soundEnabled = true;
let staffUnlocked = sessionStorage.getItem("ws_staff_unlocked") === "true";
let trackedSquadId = localStorage.getItem("ws_tracked_squad_id") || "";
let lastAlertedStatus = "";
let lastBeepSec = -1;

// ============================================================================
// INITIALIZATION & STORAGE ABSTRACTION (Firebase RTDB + Local Fallback)
// ============================================================================
function getActiveFirebaseConfig() {
  const saved = localStorage.getItem("ws_runtime_firebase_config");
  if (saved) {
    try { return JSON.parse(saved); } catch (e) {}
  }
  return window.WINTER_SHOWDOWN_FIREBASE_CONFIG || {};
}

function isValidFirebaseConfig(cfg) {
  return cfg && cfg.databaseURL && !cfg.databaseURL.includes("YOUR_PROJECT_ID") && cfg.apiKey && !cfg.apiKey.includes("YOUR_FIREBASE");
}

function initApp() {
  initSnowfall();
  if (window.location.hash === "#stage") {
    document.body.classList.add("stage-mode");
  }

  const cfg = getActiveFirebaseConfig();
  if (isValidFirebaseConfig(cfg) && typeof firebase !== "undefined") {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(cfg);
      }
      db = firebase.database();
      useFirebase = true;
      setSyncStatus(true, "Firebase Live Sync");

      db.ref(".info/serverTimeOffset").on("value", (snap) => {
        serverOffsetMs = snap.val() || 0;
      });

      const rootRef = db.ref("winterShowdown");
      rootRef.on("value", (snap) => {
        const val = snap.val();
        if (!val) {
          rootRef.set({
            config: DEFAULT_CONFIG,
            timeline: DEFAULT_TIMELINE,
            finale: DEFAULT_FINALE,
            liveArena: DEFAULT_LIVE_ARENA
          });
          return;
        }
        state.config = { ...DEFAULT_CONFIG, ...(val.config || {}) };
        state.squads = val.squads || {};
        state.matchmakingPool = val.matchmakingPool || {};
        state.matches = val.matches || {};
        state.timeline = Array.isArray(val.timeline) ? val.timeline : Object.values(val.timeline || DEFAULT_TIMELINE);
        state.finale = { ...DEFAULT_FINALE, ...(val.finale || {}) };
        state.liveArena = { ...DEFAULT_LIVE_ARENA, ...(val.liveArena || {}) };
        renderAll();
      });
    } catch (err) {
      console.error("Firebase init failed, switching to Local Sandbox:", err);
      initLocalFallback();
    }
  } else {
    initLocalFallback();
  }

  setInterval(tickArenaClock, 80);
}

function initLocalFallback() {
  useFirebase = false;
  setSyncStatus(false, "Local Sandbox (Set Firebase Keys)");
  const raw = localStorage.getItem("ws_local_db");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      state = {
        config: { ...DEFAULT_CONFIG, ...(parsed.config || {}) },
        squads: parsed.squads || {},
        matchmakingPool: parsed.matchmakingPool || {},
        matches: parsed.matches || {},
        timeline: parsed.timeline || [...DEFAULT_TIMELINE],
        finale: { ...DEFAULT_FINALE, ...(parsed.finale || {}) },
        liveArena: { ...DEFAULT_LIVE_ARENA, ...(parsed.liveArena || {}) }
      };
    } catch (e) {}
  } else {
    persistLocalState();
  }
  window.addEventListener("storage", (e) => {
    if (e.key === "ws_local_db" && e.newValue) {
      const parsed = JSON.parse(e.newValue);
      state = { ...state, ...parsed };
      renderAll();
    }
  });
  renderAll();
}

function persistLocalState() {
  localStorage.setItem("ws_local_db", JSON.stringify(state));
  renderAll();
}

function dbSet(path, value) {
  if (useFirebase && db) {
    return db.ref("winterShowdown/" + path).set(value);
  }
  setByPath(state, path, value);
  persistLocalState();
  return Promise.resolve();
}

function dbUpdate(path, updates) {
  if (useFirebase && db) {
    return db.ref("winterShowdown/" + path).update(updates);
  }
  const target = getByPath(state, path);
  if (target && typeof target === "object") {
    Object.assign(target, updates);
  } else {
    setByPath(state, path, updates);
  }
  persistLocalState();
  return Promise.resolve();
}

function dbRemove(path) {
  if (useFirebase && db) {
    return db.ref("winterShowdown/" + path).remove();
  }
  const parts = path.split("/");
  const last = parts.pop();
  const parent = parts.length ? getByPath(state, parts.join("/")) : state;
  if (parent) delete parent[last];
  persistLocalState();
  return Promise.resolve();
}

function getByPath(obj, path) {
  return path.split("/").reduce((acc, k) => (acc ? acc[k] : undefined), obj);
}

function setByPath(obj, path, val) {
  const parts = path.split("/");
  const last = parts.pop();
  let cur = obj;
  for (const p of parts) {
    if (!cur[p]) cur[p] = {};
    cur = cur[p];
  }
  cur[last] = val;
}

function setSyncStatus(isLive, label) {
  const dot = document.getElementById("sync-dot");
  const txt = document.getElementById("sync-status-text");
  if (dot) dot.className = isLive ? "sync-dot" : "sync-dot local";
  if (txt) txt.textContent = label;
}

// ============================================================================
// SOUND & PHONE TURN ALERTS (Web Audio API + Vibration + Notifications)
// ============================================================================
function toggleSound() {
  soundEnabled = !soundEnabled;
  document.getElementById("btn-sound-toggle").textContent = soundEnabled ? "🔔 Alerts: ON" : "🔕 Alerts: OFF";
  if (soundEnabled) playTone(660, 0.12, "sine");
}

function playTone(freq = 520, duration = 0.2, type = "triangle") {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (e) {}
}

function playBuzzerSound(isSideA) {
  playTone(isSideA ? 587.33 : 440, 0.35, "sawtooth");
}

function playTurnChime() {
  playTone(523.25, 0.15, "sine");
  setTimeout(() => playTone(659.25, 0.15, "sine"), 160);
  setTimeout(() => playTone(783.99, 0.3, "sine"), 320);
  if (navigator.vibrate) navigator.vibrate([250, 120, 250]);
}

function requestBrowserNotifications() {
  if ("Notification" in window) {
    Notification.requestPermission().then((perm) => {
      showToast(perm === "granted" ? "Phone push notifications enabled!" : "Notification permission declined.");
    });
  } else {
    showToast("Browser notifications not supported on this device.");
  }
}

function checkTrackedSquadAlerts() {
  if (!trackedSquadId || !state.squads[trackedSquadId]) return;
  const sq = state.squads[trackedSquadId];
  const key = `${sq.squadId}:${sq.queueStatus}`;
  if ((sq.queueStatus === "On Deck" || sq.queueStatus === "In Arena") && lastAlertedStatus !== key) {
    lastAlertedStatus = key;
    const banner = document.getElementById("phone-turn-alert");
    const title = document.getElementById("turn-alert-title");
    title.textContent = `${sq.squadName} (${sq.squadId}) is ${sq.queueStatus.toUpperCase()}! Report to Social Hub Arena!`;
    banner.classList.add("active");
    playTurnChime();
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("IEEE Winter Showdown — Your Turn!", {
        body: `${sq.squadName} is ${sq.queueStatus}! Report to GUC Social Hub.`
      });
    }
  }
}

function dismissTurnAlert() {
  document.getElementById("phone-turn-alert").classList.remove("active");
}

// ============================================================================
// NAVIGATION & PORTAL SWITCHING
// ============================================================================
function switchPortal(mode) {
  if (mode === "staff" && !staffUnlocked) {
    requestStaffAccess();
    return;
  }
  document.getElementById("public-portal").classList.toggle("hidden", mode !== "public");
  document.getElementById("staff-portal").classList.toggle("hidden", mode !== "staff");
  document.getElementById("btn-mode-public").classList.toggle("active", mode === "public");
  document.getElementById("btn-mode-staff").classList.toggle("active", mode === "staff");
}

function switchPublicTab(tabName) {
  ["register", "mysquad", "leaderboard", "rules"].forEach((t) => {
    document.getElementById("pub-tab-" + t).classList.toggle("hidden", t !== tabName);
  });
  document.querySelectorAll("[data-pubtab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pubtab === tabName);
  });
}

function switchStaffTab(tabName) {
  ["marshal", "referee", "scorekeeper", "admin"].forEach((t) => {
    document.getElementById("staff-tab-" + t).classList.toggle("hidden", t !== tabName);
  });
  document.querySelectorAll("[data-stafftab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.stafftab === tabName);
  });
}

function requestStaffAccess() {
  if (staffUnlocked) {
    switchPortal("staff");
    return;
  }
  document.getElementById("staff-pin-input").value = "";
  document.getElementById("pin-modal").classList.add("open");
  setTimeout(() => document.getElementById("staff-pin-input").focus(), 100);
}

function verifyStaffPin() {
  const entered = document.getElementById("staff-pin-input").value.trim();
  const expected = String(state.config.staffPin || "2026");
  if (entered === expected) {
    staffUnlocked = true;
    sessionStorage.setItem("ws_staff_unlocked", "true");
    closeModal("pin-modal");
    switchPortal("staff");
    showToast("Staff Command Center unlocked!");
  } else {
    showToast("Incorrect Staff PIN.");
  }
}

function lockStaffPortal() {
  staffUnlocked = false;
  sessionStorage.removeItem("ws_staff_unlocked");
  switchPortal("public");
  showToast("Staff Command locked.");
}

function enterStageMode() {
  document.body.classList.add("stage-mode");
  window.location.hash = "stage";
}

function exitStageMode() {
  document.body.classList.remove("stage-mode");
  history.replaceState(null, "", window.location.pathname);
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function showToast(msg) {
  const el = document.getElementById("toast-msg");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

// ============================================================================
// REGISTRATION & INSTANTANEOUS TRIO MATCHMAKING ENGINE
// ============================================================================
function setRegMode(mode) {
  document.getElementById("form-trio-reg").classList.toggle("hidden", mode !== "trio");
  document.getElementById("form-pool-reg").classList.toggle("hidden", mode !== "pool");
  document.getElementById("reg-type-trio-btn").classList.toggle("active", mode === "trio");
  document.getElementById("reg-type-pool-btn").classList.toggle("active", mode === "pool");
}

function toggleDuoSecondPlayer() {
  const size = document.getElementById("pool-size").value;
  const wrap = document.getElementById("pool-p2-wrap");
  const p2Input = document.getElementById("pool-p2");
  wrap.style.display = size === "2" ? "block" : "none";
  p2Input.required = size === "2";
}

function generateNextSquadId() {
  const existingNums = Object.keys(state.squads || {})
    .map((id) => parseInt(id.replace(/\D/g, ""), 10))
    .filter((n) => !isNaN(n));
  const nextNum = existingNums.length ? Math.max(...existingNums) + 1 : 101;
  return `SQ-${nextNum}`;
}

function submitTrioRegistration(e) {
  e.preventDefault();
  if (state.config.registrationOpen === false || state.config.registrationOpen === "false") {
    showToast("Registration is currently closed by Event Admin.");
    return;
  }
  const squadId = generateNextSquadId();
  const squadName = document.getElementById("trio-name").value.trim();
  const contact = document.getElementById("trio-contact").value.trim();
  const m1 = document.getElementById("trio-m1").value.trim();
  const m2 = document.getElementById("trio-m2").value.trim();
  const m3 = document.getElementById("trio-m3").value.trim();
  const preferredDay = document.getElementById("trio-day").value;
  const powerUp = document.getElementById("trio-powerup").value;

  const squadObj = {
    squadId,
    squadName,
    members: `Z1: ${m1} | Z2: ${m2} | Z3: ${m3}`,
    contact,
    preferredDay,
    entryType: "Full Trio",
    powerUp,
    queueStatus: "Waiting",
    assignedMatch: "",
    createdAt: Date.now()
  };

  dbSet(`squads/${squadId}`, squadObj).then(() => {
    trackedSquadId = squadId;
    localStorage.setItem("ws_tracked_squad_id", squadId);
    e.target.reset();
    showToast(`Squad ${squadName} (${squadId}) registered & added to queue!`);
    switchPublicTab("mysquad");
  });
}

function submitPoolRegistration(e) {
  e.preventDefault();
  if (state.config.registrationOpen === false || state.config.registrationOpen === "false") {
    showToast("Registration is currently closed by Event Admin.");
    return;
  }
  const size = parseInt(document.getElementById("pool-size").value, 10);
  const contact = document.getElementById("pool-contact").value.trim();
  const p1 = document.getElementById("pool-p1").value.trim();
  const p2 = document.getElementById("pool-p2").value.trim();

  const players = size === 2 ? [p1, p2] : [p1];
  const poolId = "POOL-" + Date.now();

  const entry = {
    poolId,
    size,
    players,
    contact,
    createdAt: Date.now()
  };

  dbSet(`matchmakingPool/${poolId}`, entry).then(() => {
    e.target.reset();
    toggleDuoSecondPlayer();
    runInstantMatchmaking(p1);
  });
}

// Instantaneous Trio Matchmaking: Combines (Duo + Solo) or (3 Solos) into a 3-player Squad
function runInstantMatchmaking(recentPlayerName = "") {
  const poolEntries = Object.values(state.matchmakingPool || {}).sort((a, b) => a.createdAt - b.createdAt);
  if (!poolEntries.length) return;

  const duos = poolEntries.filter((x) => Number(x.size) === 2);
  const solos = poolEntries.filter((x) => Number(x.size) === 1);

  let matchedEntries = null;
  if (duos.length >= 1 && solos.length >= 1) {
    matchedEntries = [duos[0], solos[0]];
  } else if (solos.length >= 3) {
    matchedEntries = [solos[0], solos[1], solos[2]];
  }

  if (!matchedEntries) {
    showToast("Added to Matchmaking Pool! Waiting for 1–2 more players to form a Trio.");
    return;
  }

  // Shuffle players randomly so roles are assigned fairly
  const combinedPlayers = matchedEntries.flatMap((m) => m.players);
  for (let i = combinedPlayers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [combinedPlayers[i], combinedPlayers[j]] = [combinedPlayers[j], combinedPlayers[i]];
  }

  const contacts = matchedEntries.map((m) => m.contact).join(" / ");
  const squadId = generateNextSquadId();
  const adjectives = ["Glacier", "Blizzard", "Avalanche", "Frostbite", "Arctic", "Subzero", "Polar", "Icebreaker"];
  const nouns = ["Vanguard", "Wolves", "Falcons", "Titans", "Circuit", "Sparks", "Phantoms", "Knights"];
  const squadName = `${adjectives[Math.floor(Math.random() * adjectives.length)]} ${nouns[Math.floor(Math.random() * nouns.length)]} #${squadId.replace("SQ-", "")}`;

  const newSquad = {
    squadId,
    squadName,
    members: `Z1: ${combinedPlayers[0]} | Z2: ${combinedPlayers[1]} | Z3: ${combinedPlayers[2]}`,
    contact: contacts,
    preferredDay: "Wed Dec 16 (Qualifiers)",
    entryType: "Auto-Matched Trio",
    powerUp: "None",
    queueStatus: "Waiting",
    assignedMatch: "",
    createdAt: Date.now()
  };

  // Remove matched entries from pool and create the new Squad
  const deletes = matchedEntries.map((m) => dbRemove(`matchmakingPool/${m.poolId}`));
  Promise.all(deletes).then(() => dbSet(`squads/${squadId}`, newSquad)).then(() => {
    if (recentPlayerName && combinedPlayers.includes(recentPlayerName)) {
      trackedSquadId = squadId;
      localStorage.setItem("ws_tracked_squad_id", squadId);
      switchPublicTab("mysquad");
    }
    showToast(`⚡ Instant Match! Formed ${squadName} (${squadId})!`);
  });
}

function forceAutoMatchPool() {
  const poolEntries = Object.values(state.matchmakingPool || {});
  const totalPlayers = poolEntries.reduce((acc, e) => acc + (e.players ? e.players.length : 0), 0);
  if (totalPlayers < 3) {
    showToast(`Need at least 3 players in pool (currently ${totalPlayers}).`);
    return;
  }
  runInstantMatchmaking();
}

// ============================================================================
// SYNCHRONIZED 120-SECOND ARENA CLOCK & REFEREE BUZZER TERMINAL
// ============================================================================
function getRemainingSeconds() {
  const arena = state.liveArena || DEFAULT_LIVE_ARENA;
  const dur = Number(arena.durationSec || state.config.roundDurationSec || 120);
  if (arena.timerState === "RUNNING" && arena.startedAt) {
    const nowServer = Date.now() + serverOffsetMs;
    const elapsed = (nowServer - arena.startedAt) / 1000;
    return Math.max(0, dur - elapsed);
  }
  if (arena.timerState === "PAUSED") {
    return Math.max(0, Number(arena.pausedRemainingSec ?? dur));
  }
  return dur;
}

function formatClock(sec) {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
}

function tickArenaClock() {
  const rem = getRemainingSeconds();
  const formatted = formatClock(rem);
  const arena = state.liveArena || DEFAULT_LIVE_ARENA;

  ["hero-clock", "ref-clock-display", "stage-clock"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatted;
    el.classList.toggle("warning", rem <= 30 && rem > 10);
    el.classList.toggle("danger", rem <= 10);
  });

  const statusLabel = rem <= 0 ? "TIME UP!" : arena.timerState;
  ["hero-clock-status", "stage-clock-status"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = statusLabel;
  });

  // Final 10-second audio countdown ticks
  if (arena.timerState === "RUNNING" && rem > 0 && rem <= 10) {
    const whole = Math.ceil(rem);
    if (whole !== lastBeepSec) {
      lastBeepSec = whole;
      playTone(whole === 1 ? 880 : 520, 0.09, "sine");
    }
  }
}

function arenaTimerStart() {
  const arena = state.liveArena;
  const dur = arena.timerState === "PAUSED"
    ? Number(arena.pausedRemainingSec)
    : Number(state.config.roundDurationSec || 120);
  const nowServer = Date.now() + serverOffsetMs;

  dbUpdate("liveArena", {
    timerState: "RUNNING",
    durationSec: dur,
    startedAt: nowServer
  });
  playTone(784, 0.25, "triangle");
}

function arenaTimerPause() {
  const rem = getRemainingSeconds();
  dbUpdate("liveArena", {
    timerState: "PAUSED",
    pausedRemainingSec: Number(rem.toFixed(1))
  });
}

function arenaTimerReset() {
  const baseDur = Number(state.config.roundDurationSec || 120);
  lastBeepSec = -1;
  dbUpdate("liveArena", {
    timerState: "STOPPED",
    durationSec: baseDur,
    startedAt: 0,
    pausedRemainingSec: baseDur
  });
}

function arenaTimerAddTen() {
  const arena = state.liveArena;
  const newDur = Number(arena.durationSec || 120) + 10;
  const newPaused = Number(arena.pausedRemainingSec || 120) + 10;
  dbUpdate("liveArena", {
    durationSec: newDur,
    pausedRemainingSec: newPaused
  });
  showToast("+10 seconds added to Arena Clock!");
}

function triggerBuzzer(side) {
  const arena = state.liveArena;
  if (arena.buzzerWinner) return; // Already locked out!
  const now = Date.now() + serverOffsetMs;
  playBuzzerSound(side === "A");
  dbUpdate("liveArena", {
    buzzerWinner: side,
    buzzerTimestamp: now
  });
}

function resetBuzzerLockout() {
  dbUpdate("liveArena", {
    buzzerWinner: "",
    buzzerTimestamp: 0
  });
}

function adjustRefZ1(side, action) {
  const key = side === "A" ? "refZ1A" : "refZ1B";
  const cur = { ...(state.liveArena[key] || { correct: 0, wrong: 0, steal: 0 }) };
  cur[action] = (cur[action] || 0) + 1;
  dbUpdate("liveArena", { [key]: cur });
  showToast(`Lane ${side} Zone 1: +1 ${action.toUpperCase()}`);
}

function stampZoneFinish(side, zoneNum) {
  const rem = Math.round(getRemainingSeconds());
  const arena = state.liveArena;
  if (zoneNum === 2) {
    const otherKey = side === "A" ? "refZ2B" : "refZ2A";
    const myKey = side === "A" ? "refZ2A" : "refZ2B";
    const isFirst = (arena[otherKey]?.done !== "Yes") ? "Yes" : "No";
    dbUpdate("liveArena", {
      [myKey]: { done: "Yes", sec: rem, first: isFirst }
    });
    showToast(`Stamped Lane ${side} Zone 2 Finish at ${rem}s remaining!`);
  } else if (zoneNum === 3) {
    const otherKey = side === "A" ? "refZ3B" : "refZ3A";
    const myKey = side === "A" ? "refZ3A" : "refZ3B";
    const isFirst = (Number(arena[otherKey]?.digits || 0) < 4) ? "Yes" : "No";
    dbUpdate("liveArena", {
      [myKey]: { digits: 4, sec: rem, first: isFirst }
    });
    showToast(`Stamped Lane ${side} Vault Unlock at ${rem}s remaining!`);
  }
}

// ============================================================================
// QUEUE MARSHAL DISPATCH & STATUS UPDATES
// ============================================================================
function dispatchMatchToArena() {
  const sideAId = document.getElementById("dispatch-side-a").value;
  const sideBId = document.getElementById("dispatch-side-b").value;
  const matchNum = parseInt(document.getElementById("dispatch-match-num").value, 10) || 1;
  const sunsetZone = document.getElementById("dispatch-sunset-zone").value;

  const sqA = state.squads[sideAId];
  if (!sqA) {
    showToast("Select a valid Lane A Squad first.");
    return;
  }

  const isSolo = sideBId === "SOLO_BENCHMARK" || !state.squads[sideBId];
  const sqB = isSolo ? null : state.squads[sideBId];
  const baseDur = Number(state.config.roundDurationSec || 120);

  const updates = {
    matchNum,
    sideAId: sqA.squadId,
    sideAName: sqA.squadName,
    sideAMembers: sqA.members,
    sideAPowerUp: sqA.powerUp || "None",
    sideBId: isSolo ? "SOLO_BENCHMARK" : sqB.squadId,
    sideBName: isSolo ? `Solo Benchmark (${state.config.soloBenchmarkPts} pts)` : sqB.squadName,
    sideBMembers: isSolo ? "Beat 180 pts for +25 Win Bonus" : sqB.members,
    sideBPowerUp: isSolo ? "None" : (sqB.powerUp || "None"),
    sunsetZone,
    timerState: "STOPPED",
    durationSec: baseDur,
    startedAt: 0,
    pausedRemainingSec: baseDur,
    buzzerWinner: "",
    buzzerTimestamp: 0,
    refZ1A: { correct: 0, wrong: 0, steal: 0 },
    refZ1B: { correct: 0, wrong: 0, steal: 0 },
    refZ2A: { done: "No", sec: 0, first: "No" },
    refZ2B: { done: "No", sec: 0, first: "No" },
    refZ3A: { digits: 0, sec: 0, first: "No" },
    refZ3B: { digits: 0, sec: 0, first: "No" }
  };

  const p1 = dbUpdate("liveArena", updates);
  const p2 = dbUpdate(`squads/${sqA.squadId}`, { queueStatus: "In Arena", assignedMatch: `M-${matchNum}` });
  const p3 = sqB ? dbUpdate(`squads/${sqB.squadId}`, { queueStatus: "In Arena", assignedMatch: `M-${matchNum}` }) : Promise.resolve();

  Promise.all([p1, p2, p3]).then(() => {
    syncScorekeeperFromArena();
    showToast(`Match #${matchNum} dispatched to Live Arena!`);
  });
}

function markSelectedOnDeck() {
  const sideAId = document.getElementById("dispatch-side-a").value;
  const sideBId = document.getElementById("dispatch-side-b").value;
  if (state.squads[sideAId]) dbUpdate(`squads/${sideAId}`, { queueStatus: "On Deck" });
  if (state.squads[sideBId]) dbUpdate(`squads/${sideBId}`, { queueStatus: "On Deck" });
  showToast("Selected squads called ON DECK (Turn alerts sent)!");
}

function updateSquadStatus(squadId, newStatus) {
  dbUpdate(`squads/${squadId}`, { queueStatus: newStatus }).then(() => {
    showToast(`${squadId} marked as ${newStatus}`);
  });
}

function deleteSquad(squadId) {
  if (!confirm(`Remove squad ${squadId}?`)) return;
  dbRemove(`squads/${squadId}`);
}

// ============================================================================
// 3-ZONE AUTOMATED SCOREKEEPER ENGINE
// ============================================================================
function syncScorekeeperFromArena() {
  const a = state.liveArena;
  document.getElementById("sk-match-num").value = a.matchNum || 1;
  document.getElementById("sk-sunset-zone").value = a.sunsetZone || state.config.sunsetZone || "None";
  document.getElementById("sk-match-mode").value = a.sideBId === "SOLO_BENCHMARK" ? "solo" : "1v1";

  if (a.sideAId && state.squads[a.sideAId]) {
    document.getElementById("sk-a-squad").value = a.sideAId;
    document.getElementById("sk-a-powerup").value = a.sideAPowerUp || "None";
  }
  if (a.sideBId && state.squads[a.sideBId]) {
    document.getElementById("sk-b-squad").value = a.sideBId;
    document.getElementById("sk-b-powerup").value = a.sideBPowerUp || "None";
  }

  document.getElementById("sk-a-z1-c").value = a.refZ1A?.correct || 0;
  document.getElementById("sk-a-z1-w").value = a.refZ1A?.wrong || 0;
  document.getElementById("sk-a-z1-s").value = a.refZ1A?.steal || 0;

  document.getElementById("sk-b-z1-c").value = a.refZ1B?.correct || 0;
  document.getElementById("sk-b-z1-w").value = a.refZ1B?.wrong || 0;
  document.getElementById("sk-b-z1-s").value = a.refZ1B?.steal || 0;

  document.getElementById("sk-a-z2-done").value = a.refZ2A?.done || "Yes";
  document.getElementById("sk-a-z2-sec").value = a.refZ2A?.sec || 0;
  document.getElementById("sk-a-z2-first").value = a.refZ2A?.first || "No";

  document.getElementById("sk-b-z2-done").value = a.refZ2B?.done || "Yes";
  document.getElementById("sk-b-z2-sec").value = a.refZ2B?.sec || 0;
  document.getElementById("sk-b-z2-first").value = a.refZ2B?.first || "No";

  document.getElementById("sk-a-z3-dig").value = a.refZ3A?.digits || 0;
  document.getElementById("sk-a-z3-sec").value = a.refZ3A?.sec || 0;
  document.getElementById("sk-a-z3-first").value = a.refZ3A?.first || "No";

  document.getElementById("sk-b-z3-dig").value = a.refZ3B?.digits || 0;
  document.getElementById("sk-b-z3-sec").value = a.refZ3B?.sec || 0;
  document.getElementById("sk-b-z3-first").value = a.refZ3B?.first || "No";

  recalcScorekeeper();
}

function onSkSquadChange(side) {
  const prefix = side === "A" ? "sk-a" : "sk-b";
  const sqId = document.getElementById(`${prefix}-squad`).value;
  if (state.squads[sqId]) {
    document.getElementById(`${prefix}-powerup`).value = state.squads[sqId].powerUp || "None";
  }
  recalcScorekeeper();
}

function computeSideScore(prefix, sunsetZone) {
  const cfg = state.config;
  const powerUp = document.getElementById(`${prefix}-powerup`).value;
  const shieldActive = powerUp === "Shield (No Wrong Penalty)";
  const headStartSec = powerUp === "+10s Head Start" ? 10 : 0;

  // Zone 1
  const z1C = Number(document.getElementById(`${prefix}-z1-c`).value || 0);
  const z1W = shieldActive ? 0 : Number(document.getElementById(`${prefix}-z1-w`).value || 0);
  const z1S = Number(document.getElementById(`${prefix}-z1-s`).value || 0);
  const z1Raw = (z1C * Number(cfg.z1CorrectPts)) + (z1W * Number(cfg.z1WrongPts)) + (z1S * Number(cfg.z1StealPts));

  // Zone 2
  const z2Done = document.getElementById(`${prefix}-z2-done`).value === "Yes";
  const z2RawSec = Number(document.getElementById(`${prefix}-z2-sec`).value || 0);
  const z2Faults = Number(document.getElementById(`${prefix}-z2-faults`).value || 0);
  const z2First = document.getElementById(`${prefix}-z2-first`).value === "Yes";
  let z2Base = 0;
  if (z2Done) {
    const effSec = Math.max(0, z2RawSec + headStartSec - (z2Faults * Number(cfg.z2ConePenaltySec)));
    const speedPts = Math.floor(effSec / 2) * Number(cfg.speedPtsPer2Sec);
    z2Base = Number(cfg.z2BasePts) + speedPts + (z2First ? Number(cfg.z2FirstBonusPts) : 0);
  }

  // Zone 3
  const z3Digits = Math.min(4, Math.max(0, Number(document.getElementById(`${prefix}-z3-dig`).value || 0)));
  const z3Wrong = shieldActive ? 0 : Number(document.getElementById(`${prefix}-z3-w`).value || 0);
  const z3RawSec = Number(document.getElementById(`${prefix}-z3-sec`).value || 0);
  const z3First = document.getElementById(`${prefix}-z3-first`).value === "Yes";
  const unlocked = z3Digits === 4;
  const z3Speed = unlocked ? Math.floor((z3RawSec + headStartSec) / 2) * Number(cfg.speedPtsPer2Sec) : 0;
  const z3Base = (z3Digits * Number(cfg.z3DigitPts))
    + (unlocked ? Number(cfg.z3UnlockBonusPts) : 0)
    + (z3Wrong * Number(cfg.z3WrongPts))
    + z3Speed
    + (z3First ? Number(cfg.z3FirstBonusPts) : 0);

  let z1Final = sunsetZone === "Z1" ? z1Raw * 2 : z1Raw;
  let z2Final = sunsetZone === "Z2" ? z2Base * 2 : z2Base;
  let z3Final = sunsetZone === "Z3" ? z3Base * 2 : z3Base;

  if (powerUp === "2x Zone Multiplier") {
    const maxZ = Math.max(z1Final, z2Final, z3Final);
    if (maxZ === z1Final) z1Final *= 2;
    else if (maxZ === z2Final) z2Final *= 2;
    else z3Final *= 2;
  }

  const subtotal = z1Final + z2Final + z3Final;
  const tiebreakSec = (z2Done ? z2RawSec : 0) + (unlocked ? z3RawSec : 0);

  return {
    powerUp,
    z1Raw, z1Final,
    z2RawSec, z2Faults, z2Done: z2Done ? "Yes" : "No", z2First: z2First ? "Yes" : "No", z2Final,
    z3RawSec, z3Digits, z3Wrong, z3First: z3First ? "Yes" : "No", z3Final,
    subtotal,
    tiebreakSec
  };
}

function recalcScorekeeper() {
  const sunsetZone = document.getElementById("sk-sunset-zone").value;
  const mode = document.getElementById("sk-match-mode").value;
  document.getElementById("sk-sunset-indicator").textContent = `Sunset 2x Zone: ${sunsetZone}`;

  const resA = computeSideScore("sk-a", sunsetZone);
  const resB = computeSideScore("sk-b", sunsetZone);

  const winPts = Number(state.config.matchWinBonusPts || 25);
  const soloBench = Number(state.config.soloBenchmarkPts || 180);

  let bonusA = 0;
  let bonusB = 0;
  if (mode === "solo") {
    bonusA = resA.subtotal >= soloBench ? winPts : 0;
  } else {
    if (resA.subtotal > resB.subtotal) bonusA = winPts;
    else if (resB.subtotal > resA.subtotal) bonusB = winPts;
  }

  resA.matchBonus = bonusA;
  resA.grandTotal = resA.subtotal + bonusA;

  resB.matchBonus = bonusB;
  resB.grandTotal = resB.subtotal + bonusB;

  document.getElementById("sk-a-grand").textContent = `${resA.grandTotal} PTS`;
  document.getElementById("sk-a-breakdown").textContent =
    `Z1: ${resA.z1Final} | Z2: ${resA.z2Final} | Z3: ${resA.z3Final} | Win Bonus: +${bonusA} | Tiebreak: ${resA.tiebreakSec}s`;

  document.getElementById("sk-b-grand").textContent = `${resB.grandTotal} PTS`;
  document.getElementById("sk-b-breakdown").textContent =
    `Z1: ${resB.z1Final} | Z2: ${resB.z2Final} | Z3: ${resB.z3Final} | Win Bonus: +${bonusB} | Tiebreak: ${resB.tiebreakSec}s`;

  return { resA, resB, sunsetZone, mode };
}

function submitMatchScores() {
  const matchNum = parseInt(document.getElementById("sk-match-num").value, 10) || 1;
  const sqAId = document.getElementById("sk-a-squad").value;
  const sqBId = document.getElementById("sk-b-squad").value;
  const { resA, resB, sunsetZone, mode } = recalcScorekeeper();

  const sqA = state.squads[sqAId];
  if (!sqA) {
    showToast("Please select a valid Lane A Squad.");
    return;
  }

  const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const keyA = `M${matchNum}_A`;

  const rowA = {
    matchKey: keyA,
    matchNum,
    side: "A",
    squadId: sqA.squadId,
    squadName: sqA.squadName,
    members: sqA.members,
    sunsetZone,
    ...resA,
    updatedAt: nowStr
  };

  const promises = [
    dbSet(`matches/${keyA}`, rowA),
    dbUpdate(`squads/${sqA.squadId}`, { queueStatus: "Completed", assignedMatch: `M-${matchNum}` })
  ];

  if (mode === "1v1" && sqBId && state.squads[sqBId] && sqBId !== sqAId) {
    const sqB = state.squads[sqBId];
    const keyB = `M${matchNum}_B`;
    const rowB = {
      matchKey: keyB,
      matchNum,
      side: "B",
      squadId: sqB.squadId,
      squadName: sqB.squadName,
      members: sqB.members,
      sunsetZone,
      ...resB,
      updatedAt: nowStr
    };
    promises.push(dbSet(`matches/${keyB}`, rowB));
    promises.push(dbUpdate(`squads/${sqB.squadId}`, { queueStatus: "Completed", assignedMatch: `M-${matchNum}` }));
  }

  Promise.all(promises).then(() => {
    showToast(`Match #${matchNum} scores published to Live Leaderboard!`);
    switchPublicTab("leaderboard");
  });
}

function deleteMatchRow(matchKey) {
  if (!confirm(`Delete match record ${matchKey}?`)) return;
  dbRemove(`matches/${matchKey}`);
}

// ============================================================================
// ADMIN SETTINGS, FINALE BRACKET & DATA MANAGEMENT
// ============================================================================
function saveAdminConfig() {
  const updates = {
    eventTitle: document.getElementById("cfg-title").value.trim() || DEFAULT_CONFIG.eventTitle,
    venue: document.getElementById("cfg-venue").value.trim() || DEFAULT_CONFIG.venue,
    tickerMessage: document.getElementById("cfg-ticker").value.trim() || DEFAULT_CONFIG.tickerMessage,
    registrationOpen: document.getElementById("cfg-reg-open").value === "true",
    sunsetZone: document.getElementById("cfg-sunset").value,
    staffPin: document.getElementById("cfg-pin").value.trim() || "2026"
  };
  dbUpdate("config", updates).then(() => {
    dbUpdate("liveArena", { sunsetZone: updates.sunsetZone });
    showToast("Live Event Configuration saved!");
  });
}

function getSortedLeaderboard() {
  const matchList = Object.values(state.matches || {});
  const bestBySquad = {};

  matchList.forEach((m) => {
    const id = m.squadId || m.squadName;
    if (!bestBySquad[id] || Number(m.grandTotal) > Number(bestBySquad[id].grandTotal) ||
       (Number(m.grandTotal) === Number(bestBySquad[id].grandTotal) && Number(m.tiebreakSec) > Number(bestBySquad[id].tiebreakSec))) {
      bestBySquad[id] = m;
    }
  });

  return Object.values(bestBySquad).sort((a, b) => {
    if (Number(b.grandTotal) !== Number(a.grandTotal)) {
      return Number(b.grandTotal) - Number(a.grandTotal);
    }
    return Number(b.tiebreakSec || 0) - Number(a.tiebreakSec || 0);
  });
}

function autoSeedTop4Finale() {
  const lb = getSortedLeaderboard();
  if (lb.length < 4) {
    showToast("Need at least 4 ranked squads on the leaderboard to auto-seed.");
    return;
  }
  const updated = {
    SF1_A: { ...state.finale.SF1_A, squadName: `#1 ${lb[0].squadName}`, score: 0 },
    SF1_B: { ...state.finale.SF1_B, squadName: `#4 ${lb[3].squadName}`, score: 0 },
    SF2_A: { ...state.finale.SF2_A, squadName: `#2 ${lb[1].squadName}`, score: 0 },
    SF2_B: { ...state.finale.SF2_B, squadName: `#3 ${lb[2].squadName}`, score: 0 },
    FINAL_A: { ...state.finale.FINAL_A, squadName: "SF1 Winner", score: 0 },
    FINAL_B: { ...state.finale.FINAL_B, squadName: "SF2 Winner", score: 0 }
  };
  dbSet("finale", updated).then(() => showToast("Top 4 Finalists seeded into Semifinals!"));
}

function saveFinaleBracket() {
  const slots = ["SF1_A", "SF1_B", "SF2_A", "SF2_B", "FINAL_A", "FINAL_B"];
  const updated = {};
  slots.forEach((s) => {
    updated[s] = {
      ...state.finale[s],
      squadName: document.getElementById(`fin-name-${s}`).value.trim() || "TBD",
      score: Number(document.getElementById(`fin-score-${s}`).value || 0)
    };
  });
  dbSet("finale", updated).then(() => showToast("Finale Bracket updated live!"));
}

function updateTimelineStatus(idx, newStatus) {
  const updated = [...state.timeline];
  updated[idx] = { ...updated[idx], status: newStatus };
  dbSet("timeline", updated).then(() => showToast("Timeline milestone updated!"));
}

function openFirebaseModal() {
  const cur = getActiveFirebaseConfig();
  document.getElementById("firebase-json-input").value = JSON.stringify(cur, null, 2);
  document.getElementById("firebase-modal").classList.add("open");
}

function saveRuntimeFirebaseConfig() {
  let raw = document.getElementById("firebase-json-input").value.trim();
  raw = raw.replace(/^const\s+\w+\s*=\s*/, "").replace(/;$/, "");
  // Allow unquoted JS object keys
  raw = raw.replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.databaseURL) {
      showToast("Invalid config: missing databaseURL.");
      return;
    }
    localStorage.setItem("ws_runtime_firebase_config", JSON.stringify(parsed));
    showToast("Firebase config saved! Reloading...");
    setTimeout(() => window.location.reload(), 600);
  } catch (e) {
    showToast("Could not parse config. Paste valid JSON keys.");
  }
}

function loadDemoData() {
  const demoSquads = {
    "SQ-101": { squadId: "SQ-101", squadName: "Subzero Circuits", members: "Z1: Youssef (64-1102) | Z2: Farah (67-2310) | Z3: Karim (64-8821)", contact: "01011223344", entryType: "Full Trio", powerUp: "+10s Head Start", queueStatus: "Completed", assignedMatch: "M-1", createdAt: Date.now() - 3600000 },
    "SQ-102": { squadId: "SQ-102", squadName: "Avalanche Engineers", members: "Z1: Nadine (67-4412) | Z2: Omar (64-5501) | Z3: Hady (61-9920)", contact: "01122334455", entryType: "Full Trio", powerUp: "None", queueStatus: "Completed", assignedMatch: "M-1", createdAt: Date.now() - 3500000 },
    "SQ-103": { squadId: "SQ-103", squadName: "Frostbyte Falcons", members: "Z1: Jana (70-1204) | Z2: Tarek (67-3321) | Z3: Nour (64-7741)", contact: "01233445566", entryType: "Auto-Matched Trio", powerUp: "Shield (No Wrong Penalty)", queueStatus: "On Deck", assignedMatch: "M-2", createdAt: Date.now() - 2400000 },
    "SQ-104": { squadId: "SQ-104", squadName: "Polar Sparks", members: "Z1: Zeyad (64-3019) | Z2: Mariam (67-8102) | Z3: Seif (70-4410)", contact: "01099887766", entryType: "Full Trio", powerUp: "None", queueStatus: "Waiting", assignedMatch: "", createdAt: Date.now() - 1200000 }
  };

  const demoMatches = {
    "M1_A": { matchKey: "M1_A", matchNum: 1, side: "A", squadId: "SQ-101", squadName: "Subzero Circuits", z1Final: 85, z2Final: 98, z3Final: 112, matchBonus: 25, grandTotal: 320, tiebreakSec: 76, updatedAt: "16:15:00" },
    "M1_B": { matchKey: "M1_B", matchNum: 1, side: "B", squadId: "SQ-102", squadName: "Avalanche Engineers", z1Final: 70, z2Final: 82, z3Final: 90, matchBonus: 0, grandTotal: 242, tiebreakSec: 54, updatedAt: "16:15:00" }
  };

  Promise.all([
    dbSet("squads", demoSquads),
    dbSet("matches", demoMatches)
  ]).then(() => showToast("Demo squads & sample match loaded!"));
}

function resetAllEventData() {
  if (!confirm("Clear all squads, matchmaking pool, and match scores?")) return;
  Promise.all([
    dbSet("squads", {}),
    dbSet("matchmakingPool", {}),
    dbSet("matches", {}),
    dbSet("finale", DEFAULT_FINALE),
    dbSet("liveArena", DEFAULT_LIVE_ARENA)
  ]).then(() => showToast("All event test data cleared."));
}

function exportEventJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Winter_Showdown_Backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function exportLeaderboardCSV() {
  const lb = getSortedLeaderboard();
  const rows = [
    ["Rank", "SquadID", "SquadName", "Z1_Final", "Z2_Final", "Z3_Final", "MatchBonus", "GrandTotal", "TiebreakSec"],
    ...lb.map((r, i) => [i + 1, r.squadId, `"${r.squadName}"`, r.z1Final, r.z2Final, r.z3Final, r.matchBonus, r.grandTotal, r.tiebreakSec])
  ];
  const csv = rows.map((r) => r.join(",")).join("
");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Winter_Showdown_Leaderboard_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ============================================================================
// RENDERING UI VIEWS
// ============================================================================
function renderAll() {
  const cfg = state.config;
  const arena = state.liveArena;

  // Header & Ticker
  document.getElementById("hdr-event-title").textContent = cfg.eventTitle;
  document.getElementById("hdr-venue").textContent = `${cfg.venue} • Dec 16–17, 2026`;
  document.getElementById("live-ticker-text").textContent = cfg.tickerMessage;

  const regOpen = cfg.registrationOpen !== false && cfg.registrationOpen !== "false";
  const regBadge = document.getElementById("reg-open-badge");
  regBadge.textContent = regOpen ? "FREE ENTRY • OPEN" : "REGISTRATION CLOSED";
  regBadge.className = regOpen ? "badge badge-emerald" : "badge badge-crimson";

  // Hero & Stage Arena Banner
  const sunset = arena.sunsetZone || cfg.sunsetZone || "None";
  document.getElementById("hero-match-num").textContent = `MATCH #${arena.matchNum || 1}`;
  document.getElementById("hero-side-a-name").textContent = arena.sideAName || "Waiting for Match";
  document.getElementById("hero-side-a-meta").textContent = arena.sideAMembers || "Lane A";
  document.getElementById("hero-side-b-name").textContent = arena.sideBName || "Open Slot";
  document.getElementById("hero-side-b-meta").textContent = arena.sideBMembers || "Lane B";
  document.getElementById("hero-sunset-badge").textContent = `SUNSET 2X: ${sunset}`;

  document.getElementById("stage-title").textContent = `${cfg.eventTitle} — LIVE ARENA`;
  document.getElementById("stage-match-badge").textContent = `MATCH #${arena.matchNum || 1}`;
  document.getElementById("stage-sunset-badge").textContent = `SUNSET 2X: ${sunset}`;
  document.getElementById("stage-side-a").textContent = arena.sideAName || "Waiting...";
  document.getElementById("stage-side-a-members").textContent = arena.sideAMembers || "";
  document.getElementById("stage-side-b").textContent = arena.sideBName || "Waiting...";
  document.getElementById("stage-side-b-members").textContent = arena.sideBMembers || "";

  const squadsList = Object.values(state.squads || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const waitingCount = squadsList.filter((s) => s.queueStatus === "Waiting" || s.queueStatus === "On Deck").length;
  document.getElementById("hero-queue-count").textContent = `${waitingCount} Squads in Queue`;

  const onDeckSquads = squadsList.filter((s) => s.queueStatus === "On Deck");
  document.getElementById("stage-ondeck-list").textContent = onDeckSquads.length
    ? onDeckSquads.map((s) => `${s.squadName} (${s.squadId})`).join("  •  ")
    : "No squads currently on deck";

  renderPoolAndQueue(squadsList);
  renderMySquadCard(squadsList);
  renderLeaderboard();
  renderFinaleBrackets();
  renderTimeline();
  renderRefereeTerminal();
  renderScorekeeperDropdowns(squadsList);
  renderAdminFields();
  checkTrackedSquadAlerts();
}

function renderPoolAndQueue(squadsList) {
  const poolEntries = Object.values(state.matchmakingPool || {});
  const totalPoolPlayers = poolEntries.reduce((acc, e) => acc + (e.players ? e.players.length : 0), 0);
  document.getElementById("pool-waiting-badge").textContent = `${totalPoolPlayers} Player(s) Waiting`;

  const poolHtml = poolEntries.length
    ? poolEntries.map((p) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:rgba(7,17,31,0.75);border:1px solid var(--border-ice);border-radius:8px;margin-bottom:6px;">
          <div>
            <span class="badge badge-gold">${p.size === 2 ? "DUO" : "SOLO"}</span>
            <strong style="margin-left:6px;">${(p.players || []).join(" & ")}</strong>
          </div>
          <span style="font-size:0.75rem;color:var(--text-muted);">Waiting for trio...</span>
        </div>`).join("")
    : `<p style="color:var(--text-muted);font-size:0.85rem;">No solo/duo players waiting right now—join to start a trio!</p>`;

  document.getElementById("public-pool-list").innerHTML = poolHtml;
  document.getElementById("staff-pool-list").innerHTML = poolEntries.length
    ? poolEntries.map((p) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:rgba(7,17,31,0.75);border:1px solid var(--border-ice);border-radius:8px;margin-bottom:6px;">
          <div><strong>${(p.players || []).join(" & ")}</strong> <span style="font-size:0.78rem;color:var(--text-muted);">(${p.contact})</span></div>
          <button class="btn btn-danger btn-sm" onclick="dbRemove('matchmakingPool/${p.poolId}')">✕</button>
        </div>`).join("")
    : `<p style="color:var(--text-muted);font-size:0.85rem;">Matchmaking pool is empty.</p>`;

  // Public Queue Table
  const activeQueue = squadsList.filter((s) => s.queueStatus !== "Completed");
  document.getElementById("public-queue-tbody").innerHTML = activeQueue.length
    ? activeQueue.map((s) => `
        <tr>
          <td><strong>${s.squadId}</strong></td>
          <td>${s.squadName}</td>
          <td><span class="badge badge-muted">${s.entryType || "Trio"}</span></td>
          <td>${statusBadge(s.queueStatus)}</td>
        </tr>`).join("")
    : `<tr><td colspan="4" style="color:var(--text-muted);">Queue is open! Register above.</td></tr>`;

  // Staff Queue Table
  const filter = document.getElementById("marshal-status-filter")?.value || "ALL";
  const filteredStaff = filter === "ALL" ? squadsList : squadsList.filter((s) => s.queueStatus === filter);
  document.getElementById("staff-queue-tbody").innerHTML = filteredStaff.length
    ? filteredStaff.map((s) => `
        <tr>
          <td><strong>${s.squadId}</strong></td>
          <td><strong>${s.squadName}</strong></td>
          <td style="font-size:0.78rem;color:var(--text-muted);">${s.members}</td>
          <td>${s.contact}</td>
          <td><span class="badge badge-gold">${s.powerUp || "None"}</span></td>
          <td>${statusBadge(s.queueStatus)}</td>
          <td style="display:flex;gap:4px;flex-wrap:wrap;">
            <button class="btn btn-gold btn-sm" onclick="updateSquadStatus('${s.squadId}', 'On Deck')">On Deck</button>
            <button class="btn btn-emerald btn-sm" onclick="updateSquadStatus('${s.squadId}', 'In Arena')">In Arena</button>
            <button class="btn btn-outline btn-sm" onclick="updateSquadStatus('${s.squadId}', 'Completed')">Done</button>
            <button class="btn btn-danger btn-sm" onclick="deleteSquad('${s.squadId}')">✕</button>
          </td>
        </tr>`).join("")
    : `<tr><td colspan="7" style="color:var(--text-muted);">No squads matching filter.</td></tr>`;

  // Marshal Dispatch Dropdowns
  const optionsHtml = squadsList
    .filter((s) => s.queueStatus !== "Completed")
    .map((s) => `<option value="${s.squadId}">${s.squadId} — ${s.squadName} (${s.queueStatus})</option>`)
    .join("");

  const selA = document.getElementById("dispatch-side-a");
  const selB = document.getElementById("dispatch-side-b");
  const prevA = selA.value;
  const prevB = selB.value;
  selA.innerHTML = optionsHtml || `<option value="">-- No Waiting Squads --</option>`;
  selB.innerHTML = `<option value="SOLO_BENCHMARK">-- Solo Run (vs ${state.config.soloBenchmarkPts} pt Benchmark) --</option>` + optionsHtml;
  if (prevA && state.squads[prevA]) selA.value = prevA;
  if (prevB && (prevB === "SOLO_BENCHMARK" || state.squads[prevB])) selB.value = prevB;

  const nextMatchNum = Object.values(state.matches || {}).reduce((m, r) => Math.max(m, Number(r.matchNum || 0)), 0) + 1;
  document.getElementById("marshal-next-match-badge").textContent = `Next: Match #${nextMatchNum}`;
}

function statusBadge(st) {
  if (st === "In Arena") return `<span class="badge badge-crimson">🔥 IN ARENA</span>`;
  if (st === "On Deck") return `<span class="badge badge-gold">📢 ON DECK</span>`;
  if (st === "Completed") return `<span class="badge badge-emerald">✅ Completed</span>`;
  return `<span class="badge badge-cyan">⏳ Waiting</span>`;
}

function selectTrackedSquad(id) {
  trackedSquadId = id;
  localStorage.setItem("ws_tracked_squad_id", id);
  renderMySquadCard();
}

function renderMySquadCard(squadsList = Object.values(state.squads || {})) {
  const sel = document.getElementById("mysquad-select");
  const query = (document.getElementById("mysquad-search")?.value || "").trim().toLowerCase();

  sel.innerHTML = `<option value="">-- Choose Your Squad --</option>` +
    squadsList.map((s) => `<option value="${s.squadId}" ${s.squadId === trackedSquadId ? "selected" : ""}>${s.squadId} — ${s.squadName}</option>`).join("");

  let sq = trackedSquadId ? state.squads[trackedSquadId] : null;
  if (query) {
    sq = squadsList.find((s) =>
      s.squadId.toLowerCase().includes(query) ||
      s.squadName.toLowerCase().includes(query) ||
      (s.contact || "").toLowerCase().includes(query)
    ) || sq;
  }

  const box = document.getElementById("mysquad-detail-box");
  if (!sq) {
    box.innerHTML = `<p style="color:var(--text-muted);font-size:0.9rem;">No squad selected yet. Choose your squad above to enable live turn notifications on this phone.</p>`;
    return;
  }

  const waitingAhead = squadsList.filter((s) => s.queueStatus === "Waiting" && (s.createdAt || 0) < (sq.createdAt || 0)).length;
  const myMatch = Object.values(state.matches || {}).find((m) => m.squadId === sq.squadId);

  box.innerHTML = `
    <div style="background:rgba(7,17,31,0.82);border:1px solid var(--border-bright);border-radius:14px;padding:18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
        <div>
          <span class="badge badge-cyan">${sq.squadId}</span>
          <h3 style="font-size:1.3rem;margin-top:4px;">${sq.squadName}</h3>
        </div>
        <div>${statusBadge(sq.queueStatus)}</div>
      </div>
      <p style="font-size:0.86rem;color:var(--frost);margin-bottom:8px;"><strong>Roster:</strong> ${sq.members}</p>
      <p style="font-size:0.84rem;color:var(--text-muted);margin-bottom:12px;">
        <strong>Power-Up:</strong> ${sq.powerUp || "None"} •
        <strong>Queue Position:</strong> ${sq.queueStatus === "Waiting" ? `${waitingAhead} squad(s) ahead of you` : sq.queueStatus}
      </p>
      ${myMatch ? `
        <div class="stat-kpi">
          <div class="kpi-lbl">Official Qualifying Score</div>
          <div class="kpi-val">${myMatch.grandTotal} PTS</div>
          <div style="font-size:0.82rem;color:var(--frost);">Z1: ${myMatch.z1Final} • Z2: ${myMatch.z2Final} • Z3: ${myMatch.z3Final} • Bonus: +${myMatch.matchBonus}</div>
        </div>` : ""}
    </div>`;
}

function renderLeaderboard() {
  const lb = getSortedLeaderboard();
  const filter = (document.getElementById("lb-filter-input")?.value || "").trim().toLowerCase();
  const filtered = filter ? lb.filter((r) => r.squadName.toLowerCase().includes(filter) || (r.squadId || "").toLowerCase().includes(filter)) : lb;

  const tbody = document.getElementById("leaderboard-tbody");
  tbody.innerHTML = filtered.length
    ? filtered.map((r, idx) => {
        const rank = lb.indexOf(r) + 1;
        const isTop4 = rank <= 4;
        const isCutline = rank === 4;
        return `
          <tr class="${isTop4 ? "top4-row" : ""} ${isCutline ? "cutline-row" : ""}">
            <td><strong>#${rank}</strong> ${isTop4 ? "👑" : ""}</td>
            <td><strong>${r.squadName}</strong> <span style="font-size:0.75rem;color:var(--text-muted);">(${r.squadId})</span></td>
            <td>${r.z1Final}</td>
            <td>${r.z2Final}</td>
            <td>${r.z3Final}</td>
            <td>+${r.matchBonus}</td>
            <td><strong style="color:var(--cyan);font-size:0.98rem;">${r.grandTotal}</strong></td>
            <td>${r.tiebreakSec || 0}s</td>
          </tr>`;
      }).join("")
    : `<tr><td colspan="8" style="color:var(--text-muted);">No match scores recorded yet.</td></tr>`;

  // Stage Leaderboard (Top 10)
  document.getElementById("stage-leaderboard-tbody").innerHTML = lb.slice(0, 10).map((r, i) => `
    <tr class="${i < 4 ? "top4-row" : ""}">
      <td><strong>#${i + 1}</strong></td>
      <td><strong>${r.squadName}</strong></td>
      <td>${r.z1Final}</td>
      <td>${r.z2Final}</td>
      <td>${r.z3Final}</td>
      <td><strong style="color:var(--cyan);">${r.grandTotal}</strong></td>
    </tr>`).join("") || `<tr><td colspan="6" style="color:var(--text-muted);">Awaiting first match scores...</td></tr>`;

  // Scorekeeper Logged Matches Table
  const allMatches = Object.values(state.matches || {}).sort((a, b) => Number(b.matchNum) - Number(a.matchNum));
  document.getElementById("matches-log-tbody").innerHTML = allMatches.map((m) => `
    <tr>
      <td>M-${m.matchNum}</td>
      <td>${m.side}</td>
      <td><strong>${m.squadName}</strong></td>
      <td>${m.z1Final}</td>
      <td>${m.z2Final}</td>
      <td>${m.z3Final}</td>
      <td>+${m.matchBonus}</td>
      <td><strong>${m.grandTotal}</strong></td>
      <td><button class="btn btn-danger btn-sm" onclick="deleteMatchRow('${m.matchKey}')">✕</button></td>
    </tr>`).join("") || `<tr><td colspan="9" style="color:var(--text-muted);">No matches logged yet.</td></tr>`;
}

function renderFinaleBrackets() {
  const f = state.finale || DEFAULT_FINALE;
  const html = `
    <div class="bracket-match">
      <div style="font-size:0.76rem;font-weight:800;color:var(--cyan);">SEMIFINAL 1 (SEED #1 vs #4)</div>
      <div class="bracket-slot"><span>${f.SF1_A?.squadName || "Seed #1"}</span><span class="badge badge-cyan">${f.SF1_A?.score || 0}</span></div>
      <div class="bracket-slot"><span>${f.SF1_B?.squadName || "Seed #4"}</span><span class="badge badge-cyan">${f.SF1_B?.score || 0}</span></div>
    </div>
    <div class="bracket-match">
      <div style="font-size:0.76rem;font-weight:800;color:var(--cyan);">SEMIFINAL 2 (SEED #2 vs #3)</div>
      <div class="bracket-slot"><span>${f.SF2_A?.squadName || "Seed #2"}</span><span class="badge badge-cyan">${f.SF2_A?.score || 0}</span></div>
      <div class="bracket-slot"><span>${f.SF2_B?.squadName || "Seed #3"}</span><span class="badge badge-cyan">${f.SF2_B?.score || 0}</span></div>
    </div>
    <div class="bracket-match" style="border-color:var(--gold);">
      <div style="font-size:0.76rem;font-weight:800;color:var(--gold);">🏆 CHAMPIONSHIP GRAND FINAL</div>
      <div class="bracket-slot"><span>${f.FINAL_A?.squadName || "SF1 Winner"}</span><span class="badge badge-gold">${f.FINAL_A?.score || 0}</span></div>
      <div class="bracket-slot"><span>${f.FINAL_B?.squadName || "SF2 Winner"}</span><span class="badge badge-gold">${f.FINAL_B?.score || 0}</span></div>
    </div>`;

  document.getElementById("public-finale-bracket").innerHTML = html;
  document.getElementById("stage-finale-bracket").innerHTML = html;
}

function renderTimeline() {
  const tl = state.timeline || [];
  document.getElementById("public-timeline-tbody").innerHTML = tl.map((t) => {
    const b = t.status === "LIVE NOW"
      ? `<span class="badge badge-crimson">🔴 LIVE NOW</span>`
      : t.status === "Completed"
        ? `<span class="badge badge-emerald">Completed</span>`
        : `<span class="badge badge-muted">Upcoming</span>`;
    return `
      <tr>
        <td><strong>${t.day}</strong></td>
        <td>${t.timeWindow}</td>
        <td><strong>${t.title}</strong></td>
        <td style="color:var(--text-muted);">${t.description}</td>
        <td>${b}</td>
      </tr>`;
  }).join("");

  document.getElementById("admin-timeline-tbody").innerHTML = tl.map((t, i) => `
    <tr>
      <td>${t.id}</td>
      <td>${t.day} • ${t.timeWindow}</td>
      <td><strong>${t.title}</strong></td>
      <td>
        <select onchange="updateTimelineStatus(${i}, this.value)">
          <option value="Upcoming" ${t.status === "Upcoming" ? "selected" : ""}>Upcoming</option>
          <option value="LIVE NOW" ${t.status === "LIVE NOW" ? "selected" : ""}>LIVE NOW</option>
          <option value="Completed" ${t.status === "Completed" ? "selected" : ""}>Completed</option>
        </select>
      </td>
    </tr>`).join("");
}

function renderRefereeTerminal() {
  const a = state.liveArena;
  const cfg = state.config;
  document.getElementById("ref-match-label").textContent = `Active Match #${a.matchNum || 1}`;
  document.getElementById("pad-a-name").textContent = a.sideAName || "Side A Squad";
  document.getElementById("pad-b-name").textContent = a.sideBName || "Side B Squad";

  const padA = document.getElementById("pad-side-a");
  const padB = document.getElementById("pad-side-b");
  const banner = document.getElementById("buzzer-status-banner");

  padA.classList.remove("buzzed-winner", "buzzed-locked");
  padB.classList.remove("buzzed-winner", "buzzed-locked");

  if (a.buzzerWinner === "A") {
    padA.classList.add("buzzed-winner");
    padB.classList.add("buzzed-locked");
    banner.textContent = `🚨 LANE A (${a.sideAName}) BUZZED FIRST!`;
    banner.style.color = "#34d399";
  } else if (a.buzzerWinner === "B") {
    padB.classList.add("buzzed-winner");
    padA.classList.add("buzzed-locked");
    banner.textContent = `🚨 LANE B (${a.sideBName}) BUZZED FIRST!`;
    banner.style.color = "#c4b5fd";
  } else {
    banner.textContent = "BUZZERS ARMED — Waiting for first tap...";
    banner.style.color = "var(--cyan)";
  }

  const ptsA = (a.refZ1A?.correct || 0) * cfg.z1CorrectPts + (a.refZ1A?.wrong || 0) * cfg.z1WrongPts + (a.refZ1A?.steal || 0) * cfg.z1StealPts;
  const ptsB = (a.refZ1B?.correct || 0) * cfg.z1CorrectPts + (a.refZ1B?.wrong || 0) * cfg.z1WrongPts + (a.refZ1B?.steal || 0) * cfg.z1StealPts;
  document.getElementById("ref-z1-a-pts").textContent = `${ptsA} pts`;
  document.getElementById("ref-z1-b-pts").textContent = `${ptsB} pts`;
}

function renderScorekeeperDropdowns(squadsList) {
  const opts = squadsList.map((s) => `<option value="${s.squadId}">${s.squadId} — ${s.squadName}</option>`).join("");
  const skA = document.getElementById("sk-a-squad");
  const skB = document.getElementById("sk-b-squad");
  const prevA = skA.value || state.liveArena.sideAId;
  const prevB = skB.value || state.liveArena.sideBId;
  skA.innerHTML = opts || `<option value="">-- No Squads --</option>`;
  skB.innerHTML = opts || `<option value="">-- No Squads --</option>`;
  if (prevA && state.squads[prevA]) skA.value = prevA;
  if (prevB && state.squads[prevB]) skB.value = prevB;
  recalcScorekeeper();
}

function renderAdminFields() {
  const cfg = state.config;
  document.getElementById("cfg-title").value = cfg.eventTitle;
  document.getElementById("cfg-venue").value = cfg.venue;
  document.getElementById("cfg-ticker").value = cfg.tickerMessage;
  document.getElementById("cfg-reg-open").value = String(cfg.registrationOpen !== false && cfg.registrationOpen !== "false");
  document.getElementById("cfg-sunset").value = cfg.sunsetZone || "None";
  document.getElementById("cfg-pin").value = cfg.staffPin || "2026";

  const f = state.finale || DEFAULT_FINALE;
  const slots = ["SF1_A", "SF1_B", "SF2_A", "SF2_B", "FINAL_A", "FINAL_B"];
  document.getElementById("admin-finale-editor").innerHTML = slots.map((s) => `
    <div style="display:grid;grid-template-columns:110px 1fr 75px;gap:8px;align-items:center;margin-bottom:6px;">
      <span style="font-size:0.76rem;font-weight:700;color:var(--cyan);">${f[s]?.stage} (${f[s]?.seedLabel})</span>
      <input type="text" id="fin-name-${s}" value="${f[s]?.squadName || ""}" />
      <input type="number" id="fin-score-${s}" value="${f[s]?.score || 0}" />
    </div>`).join("");
}

// ============================================================================
// AMBIENT WINTER SNOWFALL EFFECT
// ============================================================================
function initSnowfall() {
  const canvas = document.getElementById("snow-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener("resize", () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const flakes = Array.from({ length: 55 }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 2.4 + 0.8,
    d: Math.random() * 0.6 + 0.3
  }));

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(224, 242, 254, 0.65)";
    ctx.beginPath();
    for (const f of flakes) {
      ctx.moveTo(f.x, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2, true);
    }
    ctx.fill();
    for (const f of flakes) {
      f.y += f.d;
      f.x += Math.sin(f.y * 0.01) * 0.3;
      if (f.y > h) {
        f.y = -5;
        f.x = Math.random() * w;
      }
    }
    requestAnimationFrame(draw);
  }
  draw();
}

window.addEventListener("DOMContentLoaded", initApp);
