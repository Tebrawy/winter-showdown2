import { initializeApp, getApps, deleteApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  getDatabase,
  ref,
  onValue,
  set,
  update,
  remove,
  runTransaction
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-database.js";
import { DEFAULT_FIREBASE_CONFIG, STAFF_PINS } from "./firebase-config.js";

/* ==========================================================================
   1. DEFAULT EVENT CONFIG & ZONE 1 TRIVIA BANK
   ========================================================================== */
const LOCAL_STATE_KEY = "ws_clean_state_v3";
const FB_OVERRIDE_KEY = "ws_firebase_config";
const MY_SQUAD_KEY = "ws_my_squad_id";

const DEFAULT_EVENT_INFO = {
  title: "WINTER SHOWDOWN",
  meta: "Social Hub · GUC Campus · Dec 16–17, 2026",
  about:
    "Team up in squads of 3 for a high-energy 120-second gauntlet across three fast-paced arena zones. Race the clock, outsmart rival squads, and climb the live leaderboard to qualify for the Top 4 Championship Finale!",
  z1Title: "Zone 1 · Trivia Blitz",
  z1Desc:
    "Rapid-fire general & tech trivia. Buzz in fast and answer accurately to build your early lead.",
  z2Title: "Zone 2 · Obstacle Sprint",
  z2Desc:
    "Physical precision & speed challenge. Clear the lane cleanly without cone penalties.",
  z3Title: "Zone 3 · Code Cracker",
  z3Desc:
    "Decode the final lock before the 2:00 buzzer sounds to claim massive completion bonuses.",
  reward1: "To be announced soon — Champion Trophy + Grand Prize Pack",
  reward2: "To be announced soon — Silver Medals + Sponsor Vouchers",
  reward3: "To be announced soon — Bronze Medals + IEEE Merch",
  rewardBonus: "Special holiday giveaways throughout the event!"
};

const DEFAULT_Z1_QUESTIONS = [
  { q: "What does CPU stand for?", a: "Central Processing Unit" },
  { q: "Which planet in our solar system has the most moons?", a: "Saturn" },
  { q: "In binary, what is the decimal number 10?", a: "1010" },
  { q: "What chemical element has the symbol 'Au'?", a: "Gold" },
  { q: "Who is considered the first computer programmer?", a: "Ada Lovelace" },
  { q: "What does HTTP stand for?", a: "HyperText Transfer Protocol" },
  { q: "Which layer of the OSI model handles IP routing?", a: "Network Layer (Layer 3)" },
  { q: "What is the speed of light in vacuum (approx. in km/s)?", a: "300,000 km/s" },
  { q: "Which company created the TypeScript programming language?", a: "Microsoft" },
  { q: "What is the powerhouse of the cell?", a: "Mitochondria" },
  { q: "In Git, which command creates a new branch and switches to it?", a: "git checkout -b (or git switch -c)" },
  { q: "What year was IEEE founded (after AIEE & IRE merger)?", a: "1963" },
  { q: "Which gas makes up ~78% of Earth's atmosphere?", a: "Nitrogen" },
  { q: "What does LED stand for?", a: "Light Emitting Diode" },
  { q: "How many bits are in 1 byte?", a: "8 bits" },
  { q: "What is the hardest natural substance on Earth?", a: "Diamond" },
  { q: "Which sorting algorithm has an average time complexity of O(n log n) and uses divide-and-conquer with a pivot?", a: "QuickSort" },
  { q: "What is the unit of electrical resistance?", a: "Ohm (Ω)" },
  { q: "Which continent has the most countries?", a: "Africa" },
  { q: "What does RAM stand for?", a: "Random Access Memory" }
];

/* ==========================================================================
   2. STATE MANAGEMENT
   ========================================================================== */
let db = null;
let auth = null;
let firebaseReady = false;
let serverTimeOffset = 0;
let selectedStaffRole = "queue";
let activeStaffRole = null;
let lastAlertedKey = "";
let lastBuzzHandledAt = 0;
let skEditOldMode = false;
let loadedSkSquadA = "";
let loadedSkSquadB = "";
let sharedAudioCtx = null;

let state = {
  eventInfo: { ...DEFAULT_EVENT_INFO },
  squads: {},
  timer: {
    durationSec: 120,
    remainingSec: 120,
    running: false,
    endTime: 0
  },
  zone1: {
    questions: DEFAULT_Z1_QUESTIONS.map((x) => ({ ...x })),
    currentQIndex: 0,
    revealed: true,
    buzzer: {
      lockedSide: "",
      squadId: "",
      squadName: "",
      buzzedAtMs: 0
    }
  }
};

let mySquadId = localStorage.getItem(MY_SQUAD_KEY) || "";

/* ==========================================================================
   3. INITIALIZATION & FIREBASE REAL-TIME SYNC
   ========================================================================== */
function spawnSnowflakes() {
  const layer = document.getElementById("snowLayer");
  if (!layer) return;
  const glyphs = ["❄", "❅", "❆"];
  for (let i = 0; i < 16; i++) {
    const s = document.createElement("div");
    s.className = "snowflake";
    s.textContent = glyphs[i % glyphs.length];
    s.style.left = Math.random() * 100 + "vw";
    s.style.animationDuration = 11 + Math.random() * 12 + "s";
    s.style.animationDelay = -Math.random() * 15 + "s";
    s.style.fontSize = 11 + Math.random() * 8 + "px";
    layer.appendChild(s);
  }
}

function isValidFirebaseConfig(cfg) {
  return (
    cfg &&
    typeof cfg.apiKey === "string" &&
    cfg.apiKey.length > 5 &&
    !cfg.apiKey.includes("PASTE_YOUR") &&
    typeof cfg.databaseURL === "string" &&
    cfg.databaseURL.startsWith("https://") &&
    !cfg.databaseURL.includes("PASTE_YOUR")
  );
}

function resolveFirebaseConfig() {
  const saved = localStorage.getItem(FB_OVERRIDE_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (isValidFirebaseConfig(parsed)) return parsed;
    } catch {}
  }
  if (isValidFirebaseConfig(DEFAULT_FIREBASE_CONFIG)) {
    return DEFAULT_FIREBASE_CONFIG;
  }
  return null;
}

function updateSyncIndicator(live, text) {
  const badge = document.getElementById("syncStatusBadge");
  const label = document.getElementById("syncStatusText");
  if (badge) badge.classList.toggle("live", Boolean(live));
  if (label) label.textContent = text;
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("ws_theme", theme);
  } catch {}
  syncThemeToggleUI(theme);
}

function syncThemeToggleUI(theme) {
  const current = theme || document.documentElement.getAttribute("data-theme") || "light";
  const isDark = current === "dark";
  const btn = document.getElementById("themeToggleBtn");
  const icon = document.getElementById("themeThumbIcon");
  const label = document.getElementById("themeLabelText");
  if (btn) btn.setAttribute("aria-checked", isDark ? "true" : "false");
  if (icon) icon.textContent = isDark ? "🌙" : "☀️";
  if (label) label.textContent = isDark ? "Dark" : "Light";
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  applyTheme(current === "dark" ? "light" : "dark");
}

async function initFirebaseConnection() {
  const cfg = resolveFirebaseConfig();
  if (!cfg) {
    firebaseReady = false;
    db = null;
    auth = null;
    updateSyncIndicator(false, "Local Mode (Single Device)");
    return;
  }

  updateSyncIndicator(false, "Connecting to Firebase...");

  try {
    for (const existing of getApps()) {
      await deleteApp(existing);
    }
    const app = initializeApp(cfg);
    auth = getAuth(app);
    db = getDatabase(app);

    await new Promise((resolve) => {
      const unsub = onAuthStateChanged(auth, async (user) => {
        if (!user) {
          try {
            await signInAnonymously(auth);
          } catch (err) {
            console.warn("Anonymous sign-in note:", err.message);
            unsub();
            resolve();
          }
        } else {
          unsub();
          resolve();
        }
      });
    });

    onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
      serverTimeOffset = snap.val() || 0;
    });

    onValue(ref(db, ".info/connected"), (snap) => {
      const connected = Boolean(snap.val());
      firebaseReady = connected;
      updateSyncIndicator(
        connected,
        connected ? "Firebase Live Sync Active" : "Reconnecting to Firebase..."
      );
    });

    onValue(ref(db, "eventInfo"), (snap) => {
      if (snap.exists()) {
        state.eventInfo = { ...DEFAULT_EVENT_INFO, ...snap.val() };
        saveLocalState();
        renderWelcomeContent();
      } else {
        set(ref(db, "eventInfo"), state.eventInfo).catch(() => {});
      }
    });

    onValue(ref(db, "squads"), (snap) => {
      state.squads = snap.val() || {};
      saveLocalState();
      refreshAllViews();
    });

    onValue(ref(db, "timer"), (snap) => {
      if (snap.exists()) {
        state.timer = { ...state.timer, ...snap.val() };
        saveLocalState();
        syncRefClockUI();
      } else {
        set(ref(db, "timer"), state.timer).catch(() => {});
      }
    });

    onValue(ref(db, "zone1"), (snap) => {
      if (snap.exists()) {
        const val = snap.val();
        state.zone1 = {
          questions:
            Array.isArray(val.questions) && val.questions.length
              ? val.questions
              : DEFAULT_Z1_QUESTIONS.map((x) => ({ ...x })),
          currentQIndex: typeof val.currentQIndex === "number" ? val.currentQIndex : 0,
          revealed: val.revealed !== false,
          buzzer: {
            lockedSide: "",
            squadId: "",
            squadName: "",
            buzzedAtMs: 0,
            ...(val.buzzer || {})
          }
        };
        saveLocalState();
        handleZone1BuzzerSideEffect();
        refreshAllViews();
      } else {
        set(ref(db, "zone1"), state.zone1).catch(() => {});
      }
    });
  } catch (err) {
    console.warn("Firebase connection fallback to local mode:", err);
    firebaseReady = false;
    updateSyncIndicator(false, "Firebase Error — Local Mode");
  }
}

async function initApp() {
  syncThemeToggleUI();
  spawnSnowflakes();
  updateRegRosterFields();
  loadLocalState();
  renderWelcomeContent();
  updateMyTicketNav();
  await initFirebaseConnection();
}

function loadLocalState() {
  const raw = localStorage.getItem(LOCAL_STATE_KEY) || localStorage.getItem("ws_clean_state_v2");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      state.eventInfo = { ...DEFAULT_EVENT_INFO, ...(parsed.eventInfo || {}) };
      state.squads = parsed.squads || {};
      state.timer = { ...state.timer, ...(parsed.timer || {}) };
      if (parsed.zone1) {
        state.zone1 = {
          questions:
            Array.isArray(parsed.zone1.questions) && parsed.zone1.questions.length
              ? parsed.zone1.questions
              : DEFAULT_Z1_QUESTIONS.map((x) => ({ ...x })),
          currentQIndex: typeof parsed.zone1.currentQIndex === "number" ? parsed.zone1.currentQIndex : 0,
          revealed: parsed.zone1.revealed !== false,
          buzzer: {
            lockedSide: "",
            squadId: "",
            squadName: "",
            buzzedAtMs: 0,
            ...(parsed.zone1.buzzer || {})
          }
        };
      }
    } catch {}
  }
  refreshAllViews();
}

function saveLocalState() {
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  } catch {}
}

window.addEventListener("storage", (e) => {
  if (e.key === LOCAL_STATE_KEY) {
    loadLocalState();
    renderWelcomeContent();
    handleZone1BuzzerSideEffect();
  }
});

function refreshAllViews() {
  updateMyTicketNav();
  renderMyTicket();
  renderBuzzerPadUI();
  renderStandings();
  renderQueueMarshalList();
  updateActiveLanesUI();
  renderZone1RefereePanel();
  renderZone1LiveStation();
  populateScorekeeperDropdowns();
}

/* ==========================================================================
   4. NAVIGATION HELPERS
   ========================================================================== */
function showScreen(screenId) {
  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  const target = document.getElementById(screenId);
  if (target) target.classList.add("active");

  const container = document.getElementById("mainContainer");
  if (container) {
    if (screenId === "station-scorekeeper" || screenId === "station-zone1") {
      container.classList.add("wide-mode");
    } else {
      container.classList.remove("wide-mode");
    }
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function goHome() {
  showScreen("screen-welcome");
}

function openMyTicket() {
  if (mySquadId && state.squads[mySquadId]) {
    renderMyTicket();
    showScreen("screen-ticket");
  } else {
    showScreen("screen-checkin");
  }
}

function updateMyTicketNav() {
  const btn = document.getElementById("navMyTicketBtn");
  if (!btn) return;
  if (mySquadId && state.squads[mySquadId]) {
    btn.style.display = "inline-flex";
    btn.textContent = `🎫 ${mySquadId}`;
  } else {
    btn.style.display = "none";
  }
}

/* ==========================================================================
   5. EDITABLE WELCOME PAGE CONTENT & Z1 QUESTION BANK
   ========================================================================== */
function renderWelcomeContent() {
  const info = state.eventInfo;
  document.getElementById("navEventTitle").textContent = info.title;
  document.getElementById("welcomeTitle").textContent = info.title;
  document.getElementById("welcomeMeta").textContent = info.meta;
  document.getElementById("welcomeAbout").textContent = info.about;
  document.getElementById("zone1Title").textContent = info.z1Title;
  document.getElementById("zone1Desc").textContent = info.z1Desc;
  document.getElementById("zone2Title").textContent = info.z2Title;
  document.getElementById("zone2Desc").textContent = info.z2Desc;
  document.getElementById("zone3Title").textContent = info.z3Title;
  document.getElementById("zone3Desc").textContent = info.z3Desc;
  document.getElementById("reward1Desc").textContent = info.reward1;
  document.getElementById("reward2Desc").textContent = info.reward2;
  document.getElementById("reward3Desc").textContent = info.reward3;
  document.getElementById("rewardBonusDesc").textContent = info.rewardBonus;
}

function populateAdminEditor() {
  const info = state.eventInfo;
  document.getElementById("edEventTitle").value = info.title;
  document.getElementById("edEventMeta").value = info.meta;
  document.getElementById("edEventAbout").value = info.about;
  document.getElementById("edZ1Title").value = info.z1Title;
  document.getElementById("edZ1Desc").value = info.z1Desc;
  document.getElementById("edZ2Title").value = info.z2Title;
  document.getElementById("edZ2Desc").value = info.z2Desc;
  document.getElementById("edZ3Title").value = info.z3Title;
  document.getElementById("edZ3Desc").value = info.z3Desc;
  document.getElementById("edReward1").value = info.reward1;
  document.getElementById("edReward2").value = info.reward2;
  document.getElementById("edReward3").value = info.reward3;
  document.getElementById("edRewardBonus").value = info.rewardBonus;

  const qLines = (state.zone1.questions || []).map((item) => `${item.q} | ${item.a}`).join("
");
  document.getElementById("edZ1QuestionsText").value = qLines;

  const currentCfg = resolveFirebaseConfig();
  if (currentCfg) {
    document.getElementById("adminFirebaseJson").value = JSON.stringify(currentCfg, null, 2);
  }
}

async function saveEditableEventInfo() {
  const updated = {
    title: document.getElementById("edEventTitle").value.trim() || DEFAULT_EVENT_INFO.title,
    meta: document.getElementById("edEventMeta").value.trim() || DEFAULT_EVENT_INFO.meta,
    about: document.getElementById("edEventAbout").value.trim() || DEFAULT_EVENT_INFO.about,
    z1Title: document.getElementById("edZ1Title").value.trim() || DEFAULT_EVENT_INFO.z1Title,
    z1Desc: document.getElementById("edZ1Desc").value.trim() || DEFAULT_EVENT_INFO.z1Desc,
    z2Title: document.getElementById("edZ2Title").value.trim() || DEFAULT_EVENT_INFO.z2Title,
    z2Desc: document.getElementById("edZ2Desc").value.trim() || DEFAULT_EVENT_INFO.z2Desc,
    z3Title: document.getElementById("edZ3Title").value.trim() || DEFAULT_EVENT_INFO.z3Title,
    z3Desc: document.getElementById("edZ3Desc").value.trim() || DEFAULT_EVENT_INFO.z3Desc,
    reward1: document.getElementById("edReward1").value.trim() || DEFAULT_EVENT_INFO.reward1,
    reward2: document.getElementById("edReward2").value.trim() || DEFAULT_EVENT_INFO.reward2,
    reward3: document.getElementById("edReward3").value.trim() || DEFAULT_EVENT_INFO.reward3,
    rewardBonus: document.getElementById("edRewardBonus").value.trim() || DEFAULT_EVENT_INFO.rewardBonus
  };
  state.eventInfo = updated;
  renderWelcomeContent();
  saveLocalState();
  if (db) {
    await set(ref(db, "eventInfo"), updated);
  }
  showToast("✅ Welcome page & rewards updated!");
}

async function saveZone1QuestionBank() {
  const raw = document.getElementById("edZ1QuestionsText").value.trim();
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed = lines
    .map((line) => {
      const parts = line.split("|");
      return {
        q: (parts[0] || "").trim(),
        a: (parts.slice(1).join("|") || "—").trim()
      };
    })
    .filter((item) => item.q);

  if (!parsed.length) {
    showToast("⚠️ Enter at least one question in 'Question | Answer' format.");
    return;
  }
  state.zone1.questions = parsed;
  state.zone1.currentQIndex = 0;
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "zone1"), { questions: parsed, currentQIndex: 0 });
  }
  showToast(`✅ Saved ${parsed.length} Zone 1 trivia questions!`);
}

async function resetDefaultZone1Questions() {
  state.zone1.questions = DEFAULT_Z1_QUESTIONS.map((x) => ({ ...x }));
  state.zone1.currentQIndex = 0;
  populateAdminEditor();
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "zone1"), { questions: state.zone1.questions, currentQIndex: 0 });
  }
  showToast("↺ Default Zone 1 questions restored.");
}

/* ==========================================================================
   6. SQUAD REGISTRATION (SOLO / DUO / TRIO), AUTO-PAIRING & DIGITAL TICKET
   ========================================================================== */
function getNextSquadId() {
  const nums = Object.keys(state.squads || {})
    .map((id) => parseInt(id.replace(/\D/g, ""), 10))
    .filter((n) => !Number.isNaN(n));
  const maxNum = nums.length ? Math.max(...nums) : 100;
  return "WS-" + (maxNum + 1);
}

function updateRegRosterFields() {
  const size = document.getElementById("regSize").value;
  const p2Box = document.getElementById("regP2Box");
  const p3Box = document.getElementById("regP3Box");
  const notice = document.getElementById("regFormatNotice");
  const p1Heading = document.getElementById("regP1Heading");
  const p2NameInput = document.getElementById("regP2Name");
  const p2NameLabel = document.getElementById("regP2NameLabel");

  if (size === "Solo") {
    p2Box.style.display = "none";
    p3Box.style.display = "none";
    p2NameInput.required = false;
    p1Heading.textContent = "Solo Player Information";
    notice.style.display = "block";
    notice.textContent =
      "ℹ️ Solo Entry: You'll get your ticket immediately and be auto-paired into a 3-player Trio as soon as teammates join!";
  } else if (size === "Duo") {
    p2Box.style.display = "block";
    p3Box.style.display = "none";
    p2NameInput.required = true;
    p2NameLabel.textContent = "Full Name *";
    p1Heading.textContent = "Player 1 · Squad Captain";
    notice.style.display = "block";
    notice.textContent =
      "ℹ️ Duo Squad: Fill in both players' info below — we'll auto-pair a Solo player with your squad to complete your Trio!";
  } else {
    p2Box.style.display = "block";
    p3Box.style.display = "block";
    p2NameInput.required = false;
    p2NameLabel.textContent = "Full Name";
    p1Heading.textContent = "Player 1 · Squad Captain";
    notice.style.display = "none";
  }
}

async function autoPairWaitingSolosAndDuos(preferredSquadId = "") {
  const waiting = Object.values(state.squads || {})
    .filter((s) => s.status === "Waiting")
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const duos = waiting.filter((s) => s.size === "Duo");
  const solos = waiting.filter((s) => s.size === "Solo");
  let pairedCount = 0;
  let redirectTicketId = preferredSquadId;

  // 1. Pair Duo (2) + Solo (1) -> Trio (3)
  while (duos.length > 0 && solos.length > 0) {
    const duo = duos.shift();
    const solo = solos.shift();

    duo.size = "Trio";
    duo.teammate3 = { name: solo.captain, phone: solo.phone || "" };
    duo.members = [duo.teammate2?.name, solo.captain].filter(Boolean).join(", ");
    duo.callNonce = (duo.callNonce || 0) + 1;

    if (redirectTicketId === solo.id) {
      redirectTicketId = duo.id;
    }
    delete state.squads[solo.id];
    pairedCount += 1;

    if (db) {
      await update(ref(db, "squads/" + duo.id), {
        size: "Trio",
        teammate3: duo.teammate3,
        members: duo.members,
        callNonce: duo.callNonce
      });
      await remove(ref(db, "squads/" + solo.id));
    }
  }

  // 2. Pair 3 Solos (1 + 1 + 1) -> Trio (3)
  while (solos.length >= 3) {
    const s1 = solos.shift();
    const s2 = solos.shift();
    const s3 = solos.shift();

    s1.size = "Trio";
    s1.teammate2 = { name: s2.captain, phone: s2.phone || "" };
    s1.teammate3 = { name: s3.captain, phone: s3.phone || "" };
    s1.members = [s2.captain, s3.captain].filter(Boolean).join(", ");
    s1.callNonce = (s1.callNonce || 0) + 1;

    if (redirectTicketId === s2.id || redirectTicketId === s3.id) {
      redirectTicketId = s1.id;
    }
    delete state.squads[s2.id];
    delete state.squads[s3.id];
    pairedCount += 1;

    if (db) {
      await update(ref(db, "squads/" + s1.id), {
        size: "Trio",
        teammate2: s1.teammate2,
        teammate3: s1.teammate3,
        members: s1.members,
        callNonce: s1.callNonce
      });
      await remove(ref(db, "squads/" + s2.id));
      await remove(ref(db, "squads/" + s3.id));
    }
  }

  return { pairedCount, redirectTicketId };
}

async function handleSquadRegister(e) {
  e.preventDefault();
  const name = document.getElementById("regSquadName").value.trim();
  const captain = document.getElementById("regCaptain").value.trim();
  const phone = document.getElementById("regPhone").value.trim();
  const day = document.getElementById("regDay").value;
  const size = document.getElementById("regSize").value || "Trio";

  const p2Name = size !== "Solo" ? document.getElementById("regP2Name").value.trim() : "";
  const p2Phone = size !== "Solo" ? document.getElementById("regP2Phone").value.trim() : "";
  const p3Name = size === "Trio" ? document.getElementById("regP3Name").value.trim() : "";
  const p3Phone = size === "Trio" ? document.getElementById("regP3Phone").value.trim() : "";

  if (!name || !captain || !phone) return;
  if (size === "Duo" && !p2Name) {
    showToast("Please enter Player 2's name for a Duo squad.");
    return;
  }

  const memberNames = [p2Name, p3Name].filter(Boolean).join(", ");
  const squadId = getNextSquadId();

  const squadObj = {
    id: squadId,
    name,
    captain,
    phone,
    day,
    size,
    teammate2: { name: p2Name, phone: p2Phone },
    teammate3: { name: p3Name, phone: p3Phone },
    members: memberNames,
    status: "Waiting",
    lane: "",
    lastLane: "",
    callNonce: 0,
    z1: 0,
    z2: 0,
    z3: 0,
    bonus: 0,
    total: 0,
    rawInputs: {},
    createdAt: Date.now()
  };

  state.squads[squadId] = squadObj;
  if (db) {
    await set(ref(db, "squads/" + squadId), squadObj);
  }

  let finalTicketId = squadId;
  let autoMatched = false;
  if (size === "Solo" || size === "Duo") {
    const res = await autoPairWaitingSolosAndDuos(squadId);
    if (res.pairedCount > 0) {
      finalTicketId = res.redirectTicketId;
      autoMatched = true;
    }
  }

  saveLocalState();
  mySquadId = finalTicketId;
  localStorage.setItem(MY_SQUAD_KEY, finalTicketId);
  e.target.reset();
  document.getElementById("regSize").value = "Trio";
  updateRegRosterFields();
  refreshAllViews();
  showScreen("screen-ticket");
  showToast(
    autoMatched
      ? `🎉 Auto-matched into a 3-player Trio (${finalTicketId})!`
      : `🎫 Ticket ${finalTicketId} (${size}) created!`
  );
}

function handleSquadLogin(e) {
  e.preventDefault();
  const q = document.getElementById("loginSquadQuery").value.trim().toLowerCase();
  if (!q) return;

  const squads = Object.values(state.squads || {});
  const match = squads.find(
    (s) =>
      (s.id && s.id.toLowerCase() === q) ||
      (s.name && s.name.toLowerCase() === q) ||
      (s.captain && s.captain.toLowerCase() === q) ||
      (s.phone && s.phone.replace(/\s+/g, "") === q.replace(/\s+/g, "")) ||
      (s.teammate2?.name && s.teammate2.name.toLowerCase() === q) ||
      (s.teammate3?.name && s.teammate3.name.toLowerCase() === q)
  );

  if (!match) {
    showToast("❌ Squad not found. Check your ID/Name or register first.");
    return;
  }

  mySquadId = match.id;
  localStorage.setItem(MY_SQUAD_KEY, match.id);
  document.getElementById("loginSquadQuery").value = "";
  refreshAllViews();
  showScreen("screen-ticket");
  showToast(`✅ Checked in as ${match.name}!`);
}

function logoutSquadTicket() {
  mySquadId = "";
  localStorage.removeItem(MY_SQUAD_KEY);
  updateMyTicketNav();
  showScreen("screen-checkin");
}

function toggleTicketRosterEditor(forceState) {
  const box = document.getElementById("ticketRosterEditBox");
  const sq = mySquadId ? state.squads[mySquadId] : null;
  if (!box || !sq) return;
  const show = typeof forceState === "boolean" ? forceState : box.style.display === "none";
  box.style.display = show ? "block" : "none";
  if (show) {
    const normalizedSize = ["Solo", "Duo", "Trio"].includes(sq.size) ? sq.size : "Trio";
    document.getElementById("editTicketSize").value = normalizedSize;
    document.getElementById("editTicketP2Name").value = (sq.teammate2 && sq.teammate2.name) || "";
    document.getElementById("editTicketP2Phone").value = (sq.teammate2 && sq.teammate2.phone) || "";
    document.getElementById("editTicketP3Name").value = (sq.teammate3 && sq.teammate3.name) || "";
    document.getElementById("editTicketP3Phone").value = (sq.teammate3 && sq.teammate3.phone) || "";
    syncTicketRosterEditorVisibility();
  }
}

function syncTicketRosterEditorVisibility() {
  const sz = document.getElementById("editTicketSize").value;
  document.getElementById("editTicketP2Row").style.display = sz === "Solo" ? "none" : "grid";
  document.getElementById("editTicketP3Row").style.display = sz === "Trio" ? "grid" : "none";
}

async function saveTicketRosterUpdate() {
  const sq = mySquadId ? state.squads[mySquadId] : null;
  if (!sq) return;
  const size = document.getElementById("editTicketSize").value;
  const p2Name = size !== "Solo" ? document.getElementById("editTicketP2Name").value.trim() : "";
  const p2Phone = size !== "Solo" ? document.getElementById("editTicketP2Phone").value.trim() : "";
  const p3Name = size === "Trio" ? document.getElementById("editTicketP3Name").value.trim() : "";
  const p3Phone = size === "Trio" ? document.getElementById("editTicketP3Phone").value.trim() : "";
  const members = [p2Name, p3Name].filter(Boolean).join(", ");

  const patch = {
    size,
    teammate2: { name: p2Name, phone: p2Phone },
    teammate3: { name: p3Name, phone: p3Phone },
    members
  };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  toggleTicketRosterEditor(false);
  if (db) {
    await update(ref(db, "squads/" + sq.id), patch);
  }
  showToast("✅ Squad roster updated!");
}

function renderMyTicket() {
  const sq = mySquadId ? state.squads[mySquadId] : null;
  if (!sq) return;

  document.getElementById("ticketIdText").textContent = sq.id;
  document.getElementById("ticketSquadName").textContent = sq.name;
  const fmtBadge = sq.size || "Trio";
  document.getElementById("ticketMetaText").textContent = `Captain: ${sq.captain} · ${fmtBadge} · ${sq.day}`;
  document.getElementById("ticketRosterText").textContent = sq.members
    ? `Teammates: ${sq.members}`
    : `${fmtBadge} Squad`;

  const waiting = Object.values(state.squads || {})
    .filter((s) => s.status === "Waiting" || s.status === "OnDeck")
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const posIdx = waiting.findIndex((s) => s.id === sq.id);
  document.getElementById("ticketQueuePos").textContent =
    sq.status === "Playing"
      ? sq.lane || "ARENA"
      : sq.status === "Finished" || sq.status === "Scored"
      ? "DONE"
      : posIdx >= 0
      ? `#${posIdx + 1}`
      : "—";

  const pill = document.getElementById("ticketStatusPill");
  const banner = document.getElementById("ticketCallBanner");
  const z1Panel = document.getElementById("ticketZ1BuzzerPanel");
  pill.className = "ticket-status-pill";

  if (sq.status === "Playing") {
    pill.classList.add("called");
    pill.textContent = `🚨 CALLED · ${sq.lane || "ARENA"}`;
    banner.classList.add("visible");
    document.getElementById("callBannerHeadline").textContent = `YOUR SQUAD IS UP! (${sq.lane || "ARENA"})`;
    document.getElementById("callBannerSub").textContent = `${sq.name} (${sq.id}), report to ${sq.lane || "the arena"} immediately!`;
    z1Panel.style.display = "block";
    syncTicketBuzzerButton(sq);
  } else if (sq.status === "OnDeck") {
    pill.classList.add("ondeck");
    pill.textContent = "⏳ ON DECK — GET READY";
    banner.classList.add("visible");
    document.getElementById("callBannerHeadline").textContent = "GET READY — YOU’RE ON DECK!";
    document.getElementById("callBannerSub").textContent = "Head toward the staging area. Your match starts next!";
    z1Panel.style.display = "none";
  } else if (sq.status === "Finished" || sq.status === "Scored") {
    pill.classList.add("done");
    pill.textContent = "✅ Run Completed";
    banner.classList.remove("visible");
    z1Panel.style.display = "none";
  } else {
    pill.textContent = "Waiting in Queue";
    banner.classList.remove("visible");
    z1Panel.style.display = "none";
  }

  const alertKey = `${sq.id}_${sq.status}_${sq.callNonce || 0}`;
  if ((sq.status === "Playing" || sq.status === "OnDeck") && alertKey !== lastAlertedKey) {
    lastAlertedKey = alertKey;
    triggerDeviceBuzzAndChime();
  }

  document.getElementById("tScoreZ1").textContent = sq.z1 || 0;
  document.getElementById("tScoreZ2").textContent = sq.z2 || 0;
  document.getElementById("tScoreZ3").textContent = sq.z3 || 0;
  document.getElementById("tScoreTotal").textContent = sq.total || 0;
}

function syncTicketBuzzerButton(sq) {
  const btn = document.getElementById("ticketBigBuzzerBtn");
  const note = document.getElementById("ticketBuzzerStatusNote");
  const bz = state.zone1.buzzer || {};
  const mySide = sq.lane === "Lane B" ? "B" : "A";

  btn.classList.remove("won", "locked");
  if (!bz.lockedSide) {
    btn.disabled = false;
    btn.innerHTML = `<span>🔔 BUZZ IN!</span><span style="font-size:0.82rem;font-weight:600;opacity:0.9;">Tap first to answer!</span>`;
    note.textContent = "🟢 Buzzer is OPEN — ready for next question!";
  } else if (bz.lockedSide === mySide || bz.squadId === sq.id) {
    btn.disabled = true;
    btn.classList.add("won");
    btn.innerHTML = `<span>✅ YOU BUZZED FIRST!</span><span style="font-size:0.84rem;font-weight:600;">Give your answer to the Referee now!</span>`;
    note.textContent = "🏆 Locked for your squad!";
  } else {
    btn.disabled = true;
    btn.classList.add("locked");
    btn.innerHTML = `<span>🔒 LOCKED</span><span style="font-size:0.84rem;font-weight:600;">${escapeHtml(bz.squadName || "Lane " + bz.lockedSide)} buzzed first</span>`;
    note.textContent = "Wait for the Referee to reset the buzzer for the next question.";
  }
}

function triggerDeviceBuzzAndChime() {
  if (navigator.vibrate) {
    navigator.vibrate([450, 150, 450, 150, 800]);
  }
  playChime();
}

function enableAndTestBuzz() {
  triggerDeviceBuzzAndChime();
  document.getElementById("alertStatusText").textContent = "Alerts active! Your phone just buzzed.";
  showToast("📳 Phone buzz & chime active!");
}

function acknowledgeCallUp() {
  document.getElementById("ticketCallBanner").classList.remove("visible");
  showToast("🙌 Good luck in the arena!");
}

/* ==========================================================================
   7. PUBLIC STANDINGS
   ========================================================================== */
function renderStandings() {
  const list = Object.values(state.squads || {}).sort((a, b) => (b.total || 0) - (a.total || 0));
  const tbody = document.getElementById("standingsBody");
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">No squads registered yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = list
    .map(
      (s, idx) => `
    <tr>
      <td style="font-weight:800;color:${idx < 4 ? "var(--ieee-blue)" : "var(--text-muted)"};">#${idx + 1} ${idx < 4 ? "⭐" : ""}</td>
      <td>
        <strong>${escapeHtml(s.name)}</strong>
        <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(s.id)} · ${escapeHtml(s.size || "Trio")}</div>
      </td>
      <td style="font-family:'JetBrains Mono',monospace;">${s.z1 || 0}</td>
      <td style="font-family:'JetBrains Mono',monospace;">${s.z2 || 0}</td>
      <td style="font-family:'JetBrains Mono',monospace;">${s.z3 || 0}</td>
      <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:var(--ieee-blue-dark);">${s.total || 0}</td>
    </tr>
  `
    )
    .join("");
}

/* ==========================================================================
   8. ROLE-SEPARATED STAFF PORTAL
   ========================================================================== */
function openStaffLogin() {
  showScreen("screen-staff-login");
  setTimeout(() => document.getElementById("staffPinInput").focus(), 60);
}

function selectStaffRole(role, cardEl) {
  selectedStaffRole = role;
  document.querySelectorAll(".role-card").forEach((c) => c.classList.remove("selected"));
  cardEl.classList.add("selected");
}

function switchStaffStation(role) {
  activeStaffRole = role;
  if (role === "queue") {
    renderQueueMarshalList();
    updateActiveLanesUI();
    showScreen("station-queue");
  } else if (role === "referee") {
    updateActiveLanesUI();
    syncRefClockUI();
    renderZone1RefereePanel();
    showScreen("station-referee");
  } else if (role === "zone1") {
    renderZone1LiveStation();
    showScreen("station-zone1");
  } else if (role === "scorekeeper") {
    loadedSkSquadA = "";
    loadedSkSquadB = "";
    populateScorekeeperDropdowns();
    showScreen("station-scorekeeper");
  } else if (role === "admin") {
    populateAdminEditor();
    showScreen("station-admin");
  }
}

async function unlockSelectedStation() {
  const pin = document.getElementById("staffPinInput").value.trim();
  const email = document.getElementById("staffEmailInput").value.trim();

  if (!pin) {
    showToast("Enter the Staff PIN.");
    return;
  }

  if (auth && email && !STAFF_PINS.includes(pin)) {
    try {
      await signInWithEmailAndPassword(auth, email, pin);
    } catch (err) {
      showToast("⚠️ Auth error: " + err.message);
      return;
    }
  } else if (!STAFF_PINS.includes(pin)) {
    showToast("❌ Incorrect Staff PIN.");
    return;
  }

  document.getElementById("staffPinInput").value = "";
  switchStaffStation(selectedStaffRole);
}

function exitStaffStation() {
  activeStaffRole = null;
  goHome();
}

/* ==========================================================================
   9. STATION A: QUEUE MARSHAL
   ========================================================================== */
function updateActiveLanesUI() {
  const squads = Object.values(state.squads || {});
  const laneA = squads.find((s) => s.status === "Playing" && s.lane === "Lane A");
  const laneB = squads.find((s) => s.status === "Playing" && s.lane === "Lane B");

  const labelA = laneA ? `${laneA.id} · ${laneA.name}` : "Empty";
  const labelB = laneB ? `${laneB.id} · ${laneB.name}` : "Empty";

  const qmA = document.getElementById("qmLaneA");
  const qmB = document.getElementById("qmLaneB");
  const refA = document.getElementById("refLaneA");
  const refB = document.getElementById("refLaneB");
  if (qmA) qmA.textContent = labelA;
  if (qmB) qmB.textContent = labelB;
  if (refA) refA.textContent = labelA;
  if (refB) refB.textContent = labelB;

  const strip = document.getElementById("liveArenaStrip");
  const stripMatch = document.getElementById("liveStripMatchText");
  if (strip && stripMatch) {
    if (laneA || laneB || state.timer.running) {
      strip.classList.add("visible");
      stripMatch.textContent = `🏟️ Arena Live: ${labelA} vs ${labelB}`;
    } else {
      strip.classList.remove("visible");
    }
  }

  const cardA = document.getElementById("qmLaneACard");
  const cardB = document.getElementById("qmLaneBCard");
  const subA = document.getElementById("qmLaneASub");
  const subB = document.getElementById("qmLaneBSub");
  const actA = document.getElementById("qmLaneAActions");
  const actB = document.getElementById("qmLaneBActions");

  if (cardA && subA && actA) {
    if (laneA) {
      cardA.classList.add("occupied");
      subA.textContent = `${laneA.size || "Trio"} · Capt. ${laneA.captain} (${laneA.phone || ""})`;
      actA.style.display = "flex";
      actA.innerHTML = `
        <button class="btn btn-green btn-xs" onclick="finishLaneSquad('${laneA.id}', 'Lane A')">✅ Finish</button>
        <button class="btn btn-outline btn-xs" onclick="swapOrMoveActiveLane('${laneA.id}', 'Lane B')">⇄ Move to B</button>
        <button class="btn btn-ghost btn-xs" onclick="returnLaneSquadToQueue('${laneA.id}')">↩ Back to Queue</button>
        <button class="btn btn-primary btn-xs" onclick="rebuzzLaneSquad('${laneA.id}')">📳 Buzz</button>
      `;
    } else {
      cardA.classList.remove("occupied");
      subA.textContent = "Ready for next squad";
      actA.style.display = "none";
      actA.innerHTML = "";
    }
  }

  if (cardB && subB && actB) {
    if (laneB) {
      cardB.classList.add("occupied");
      subB.textContent = `${laneB.size || "Trio"} · Capt. ${laneB.captain} (${laneB.phone || ""})`;
      actB.style.display = "flex";
      actB.innerHTML = `
        <button class="btn btn-green btn-xs" onclick="finishLaneSquad('${laneB.id}', 'Lane B')">✅ Finish</button>
        <button class="btn btn-outline btn-xs" onclick="swapOrMoveActiveLane('${laneB.id}', 'Lane A')">⇄ Move to A</button>
        <button class="btn btn-ghost btn-xs" onclick="returnLaneSquadToQueue('${laneB.id}')">↩ Back to Queue</button>
        <button class="btn btn-primary btn-xs" onclick="rebuzzLaneSquad('${laneB.id}')">📳 Buzz</button>
      `;
    } else {
      cardB.classList.remove("occupied");
      subB.textContent = "Ready for next squad";
      actB.style.display = "none";
      actB.innerHTML = "";
    }
  }
}

async function assignSquadToLane(id, targetLane) {
  const sq = state.squads[id];
  if (!sq) return;

  const existing = Object.values(state.squads || {}).find(
    (s) => s.status === "Playing" && s.lane === targetLane && s.id !== id
  );
  if (existing) {
    const ok = confirm(
      `${targetLane} currently has ${existing.id} (${existing.name}). Return them to Waiting and put ${sq.name} in ${targetLane}?`
    );
    if (!ok) return;
    existing.status = "Waiting";
    existing.lane = "";
    if (db) {
      await update(ref(db, "squads/" + existing.id), { status: "Waiting", lane: "" });
    }
  }

  const patch = {
    status: "Playing",
    lane: targetLane,
    lastLane: targetLane,
    callNonce: (sq.callNonce || 0) + 1
  };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + id), patch);
  }
  showToast(`📳 Buzz sent to ${sq.name} (${targetLane})!`);
}

async function swapOrMoveActiveLane(id, newLane) {
  const sq = state.squads[id];
  if (!sq) return;
  const oldLane = sq.lane || (newLane === "Lane A" ? "Lane B" : "Lane A");
  const otherSq = Object.values(state.squads || {}).find(
    (s) => s.status === "Playing" && s.lane === newLane && s.id !== id
  );

  sq.lane = newLane;
  sq.lastLane = newLane;
  sq.callNonce = (sq.callNonce || 0) + 1;

  if (otherSq) {
    otherSq.lane = oldLane;
    otherSq.lastLane = oldLane;
    otherSq.callNonce = (otherSq.callNonce || 0) + 1;
  }

  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + sq.id), {
      lane: sq.lane,
      lastLane: sq.lastLane,
      callNonce: sq.callNonce
    });
    if (otherSq) {
      await update(ref(db, "squads/" + otherSq.id), {
        lane: otherSq.lane,
        lastLane: otherSq.lastLane,
        callNonce: otherSq.callNonce
      });
    }
  }
  showToast(
    otherSq ? `⇄ Swapped ${sq.name} & ${otherSq.name}!` : `⇄ Moved ${sq.name} to ${newLane}!`
  );
}

async function returnLaneSquadToQueue(id) {
  const sq = state.squads[id];
  if (!sq) return;
  const patch = { status: "Waiting", lane: "" };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + id), patch);
  }
  showToast(`↩ Returned ${sq.name} to the waiting queue.`);
}

async function finishLaneSquad(id, laneName) {
  const sq = state.squads[id];
  if (!sq) return;
  const patch = {
    status: "Finished",
    lane: "",
    lastLane: laneName || sq.lastLane || sq.lane || ""
  };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + id), patch);
  }
  showToast(`✅ ${sq.name} finished & sent to Scorekeepers!`);
}

async function rebuzzLaneSquad(id) {
  const sq = state.squads[id];
  if (!sq) return;
  const nextNonce = (sq.callNonce || 0) + 1;
  sq.callNonce = nextNonce;
  saveLocalState();
  if (db) {
    await update(ref(db, "squads/" + id), { callNonce: nextNonce });
  }
  showToast(`📳 Re-buzzed ${sq.name} (${sq.lane})!`);
}

async function deleteSquadFromQueue(id) {
  const sq = state.squads[id];
  if (!sq) return;
  if (!confirm(`Remove ${sq.id} (${sq.name}) from the queue?`)) return;
  delete state.squads[id];
  saveLocalState();
  refreshAllViews();
  if (db) {
    await remove(ref(db, "squads/" + id));
  }
  showToast(`🗑️ Removed ${sq.name}.`);
}

async function runManualAutoPair() {
  const res = await autoPairWaitingSolosAndDuos();
  saveLocalState();
  refreshAllViews();
  showToast(
    res.pairedCount > 0
      ? `🎉 Paired ${res.pairedCount} Trio squad(s) from waiting Solos & Duos!`
      : "ℹ️ Not enough waiting Solos/Duos to form a full Trio yet."
  );
}

function renderQueueMarshalList() {
  const container = document.getElementById("qmSquadList");
  if (!container) return;
  const query = (document.getElementById("qmSearchInput")?.value || "").trim().toLowerCase();

  const allSquads = Object.values(state.squads || {});
  const playingCount = allSquads.filter((s) => s.status === "Playing").length;
  const completedCount = allSquads.filter(
    (s) => s.status === "Finished" || s.status === "Scored"
  ).length;

  const waitingSquads = allSquads
    .filter((s) => s.status === "Waiting" || s.status === "OnDeck")
    .filter(
      (s) =>
        !query ||
        s.name.toLowerCase().includes(query) ||
        s.id.toLowerCase().includes(query) ||
        s.captain.toLowerCase().includes(query)
    )
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const statsEl = document.getElementById("qmQueueStats");
  if (statsEl) {
    statsEl.textContent = `Waiting in Queue: ${waitingSquads.length} · In Active Lanes: ${playingCount} · Finished/Scored (Removed): ${completedCount}`;
  }

  if (!waitingSquads.length) {
    container.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:20px;">No squads waiting in queue right now.</div>`;
    return;
  }

  container.innerHTML = waitingSquads
    .map((s) => {
      const isOnDeck = s.status === "OnDeck";
      return `
        <div class="queue-item ${isOnDeck ? "on-deck" : ""}">
          <div>
            <div style="font-weight:800;color:var(--ieee-blue-dark);">
              ${escapeHtml(s.id)} · ${escapeHtml(s.name)}
              <span style="font-size:0.74rem;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--bg-subtle);color:var(--text-secondary);margin-left:5px;">
                ${escapeHtml(s.size || "Trio")}
              </span>
              <span style="font-size:0.74rem;font-weight:700;padding:2px 8px;border-radius:999px;background:${
                isOnDeck ? "var(--xmas-gold)" : "var(--ieee-blue-light)"
              };color:${isOnDeck ? "#0f172a" : "var(--ieee-blue)"};margin-left:4px;">
                ${isOnDeck ? "⏳ On Deck" : "Waiting"}
              </span>
            </div>
            <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:3px;">
              Capt. ${escapeHtml(s.captain)} · ${escapeHtml(s.phone || "")}${
                s.members ? " · Team: " + escapeHtml(s.members) : ""
              }
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="toggleOnDeckState('${s.id}')">${
              isOnDeck ? "↩ Waiting" : "⏳ On Deck"
            }</button>
            <button class="btn btn-primary btn-sm" onclick="assignSquadToLane('${s.id}', 'Lane A')">📳 Lane A</button>
            <button class="btn btn-primary btn-sm" onclick="assignSquadToLane('${s.id}', 'Lane B')">📳 Lane B</button>
            <button class="btn btn-ghost btn-sm" onclick="deleteSquadFromQueue('${s.id}')" title="Remove Squad">✕</button>
          </div>
        </div>
      `;
    })
    .join("");
}

async function toggleOnDeckState(id) {
  const sq = state.squads[id];
  if (!sq) return;
  const nextStatus = sq.status === "OnDeck" ? "Waiting" : "OnDeck";
  const patch = {
    status: nextStatus,
    lane: "",
    callNonce: (sq.callNonce || 0) + 1
  };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + id), patch);
  }
  showToast(
    nextStatus === "OnDeck" ? `⏳ ${sq.name} called On Deck!` : `Returned ${sq.name} to Waiting.`
  );
}

/* ==========================================================================
   10. ZONE 1 LIVE BUZZER + QUESTIONS & ANSWERS
   ========================================================================== */
function handleZone1BuzzerSideEffect() {
  const bz = state.zone1.buzzer || {};
  if (bz.lockedSide && bz.buzzedAtMs && bz.buzzedAtMs !== lastBuzzHandledAt) {
    lastBuzzHandledAt = bz.buzzedAtMs;
    if (activeStaffRole === "referee" || activeStaffRole === "zone1") {
      playChime(bz.lockedSide === "A" ? 880 : 660, 0.35);
      showToast(`🔔 BUZZED FIRST: Lane ${bz.lockedSide} (${bz.squadName || "Squad"})!`);
    }
  }
}

async function commitZone1Buzz(side, squadId, squadName) {
  if (state.zone1.buzzer && state.zone1.buzzer.lockedSide) return false;
  const buzzPayload = {
    lockedSide: side,
    squadId: squadId || "",
    squadName: squadName || "Lane " + side,
    buzzedAtMs: getNowMs()
  };

  if (db) {
    let won = false;
    await runTransaction(ref(db, "zone1/buzzer"), (curr) => {
      if (curr && curr.lockedSide) return;
      won = true;
      return buzzPayload;
    });
    return won;
  } else {
    state.zone1.buzzer = buzzPayload;
    saveLocalState();
    handleZone1BuzzerSideEffect();
    refreshAllViews();
    return true;
  }
}

async function triggerZone1BuzzFromTicket() {
  const sq = mySquadId ? state.squads[mySquadId] : null;
  if (!sq || sq.status !== "Playing") return;
  const side = sq.lane === "Lane B" ? "B" : "A";
  const ok = await commitZone1Buzz(side, sq.id, sq.name);
  if (ok && navigator.vibrate) navigator.vibrate([250, 80, 250]);
}

async function triggerZone1BuzzFromPad() {
  const laneName = document.getElementById("padLaneSelect").value;
  const side = laneName === "Lane B" ? "B" : "A";
  const activeSq = Object.values(state.squads || {}).find(
    (s) => s.status === "Playing" && s.lane === laneName
  );
  const ok = await commitZone1Buzz(
    side,
    activeSq ? activeSq.id : "",
    activeSq ? activeSq.name : laneName
  );
  if (ok && navigator.vibrate) navigator.vibrate([250, 80, 250]);
}

function renderBuzzerPadUI() {
  const sel = document.getElementById("padLaneSelect");
  const lbl = document.getElementById("padSquadLabel");
  const btn = document.getElementById("padBigBuzzerBtn");
  const info = document.getElementById("padLockInfo");
  if (!sel || !btn) return;

  const laneName = sel.value;
  const side = laneName === "Lane B" ? "B" : "A";
  const activeSq = Object.values(state.squads || {}).find(
    (s) => s.status === "Playing" && s.lane === laneName
  );
  if (lbl) {
    lbl.textContent = activeSq
      ? `${laneName}: ${activeSq.id} · ${activeSq.name}`
      : `${laneName} (Ready)`;
  }

  const bz = state.zone1.buzzer || {};
  btn.classList.remove("won", "locked");
  if (!bz.lockedSide) {
    btn.disabled = false;
    btn.innerHTML = `<span>🔔 BUZZ IN (${laneName.toUpperCase()})</span><span style="font-size:0.82rem;font-weight:600;opacity:0.9;">Tap first to answer!</span>`;
    if (info) info.textContent = "🟢 Buzzer Open";
  } else if (bz.lockedSide === side) {
    btn.disabled = true;
    btn.classList.add("won");
    btn.innerHTML = `<span>✅ ${laneName.toUpperCase()} BUZZED FIRST!</span><span style="font-size:0.84rem;font-weight:600;">Answer the question now!</span>`;
    if (info) info.textContent = "🏆 Locked for " + laneName;
  } else {
    btn.disabled = true;
    btn.classList.add("locked");
    btn.innerHTML = `<span>🔒 LOCKED</span><span style="font-size:0.84rem;font-weight:600;">${escapeHtml(bz.squadName || "Lane " + bz.lockedSide)} buzzed first</span>`;
    if (info) info.textContent = "Wait for Referee reset";
  }
}

async function manualTriggerBuzz(side) {
  const laneName = side === "B" ? "Lane B" : "Lane A";
  const activeSq = Object.values(state.squads || {}).find(
    (s) => s.status === "Playing" && s.lane === laneName
  );
  await commitZone1Buzz(
    side,
    activeSq ? activeSq.id : "",
    activeSq ? activeSq.name : laneName
  );
}

async function resetZone1Buzzer() {
  const emptyBuzz = { lockedSide: "", squadId: "", squadName: "", buzzedAtMs: 0 };
  state.zone1.buzzer = emptyBuzz;
  saveLocalState();
  refreshAllViews();
  if (db) {
    await set(ref(db, "zone1/buzzer"), emptyBuzz);
  }
  showToast("🔓 Zone 1 Buzzer reset & open!");
}

async function stepZ1Question(delta, alsoResetBuzzer = false) {
  const list = state.zone1.questions || DEFAULT_Z1_QUESTIONS;
  const total = list.length || 1;
  let nextIdx = (state.zone1.currentQIndex + delta) % total;
  if (nextIdx < 0) nextIdx += total;

  state.zone1.currentQIndex = nextIdx;
  state.zone1.revealed = true;
  if (alsoResetBuzzer) {
    state.zone1.buzzer = { lockedSide: "", squadId: "", squadName: "", buzzedAtMs: 0 };
  }
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "zone1"), {
      currentQIndex: nextIdx,
      revealed: true,
      ...(alsoResetBuzzer ? { buzzer: state.zone1.buzzer } : {})
    });
  }
}

async function toggleZ1QuestionReveal() {
  const nextRev = !state.zone1.revealed;
  state.zone1.revealed = nextRev;
  saveLocalState();
  refreshAllViews();
  if (db) {
    await set(ref(db, "zone1/revealed"), nextRev);
  }
}

function renderZone1RefereePanel() {
  const bzBar = document.getElementById("refBuzzerBar");
  const bzText = document.getElementById("refBuzzerText");
  const qBadge = document.getElementById("refQBadge");
  const qBody = document.getElementById("refQBody");
  const qHidden = document.getElementById("refHiddenNotice");
  const qText = document.getElementById("refQuestionText");
  const aBox = document.getElementById("refAnswerBox");
  if (!bzBar || !qText) return;

  const bz = state.zone1.buzzer || {};
  if (bz.lockedSide) {
    bzBar.classList.add("locked");
    bzText.textContent = `🚨 BUZZED FIRST: LANE ${bz.lockedSide} — ${bz.squadName || "Lane " + bz.lockedSide}`;
  } else {
    bzBar.classList.remove("locked");
    bzText.textContent = "🟢 Buzzer Open — Waiting for players...";
  }

  const list = state.zone1.questions || DEFAULT_Z1_QUESTIONS;
  const idx = Math.min(Math.max(0, state.zone1.currentQIndex || 0), list.length - 1);
  const item = list[idx] || { q: "No questions loaded", a: "—" };

  qBadge.textContent = `Question ${idx + 1} / ${list.length}`;
  qText.textContent = item.q;
  aBox.textContent = `✅ Answer: ${item.a}`;

  if (state.zone1.revealed !== false) {
    qBody.style.display = "block";
    qHidden.style.display = "none";
  } else {
    qBody.style.display = "none";
    qHidden.style.display = "block";
  }
}

/* ==========================================================================
   10B. STATION C1: ZONE 1 FAST LIVE SCOREKEEPER
   ========================================================================== */
function renderZone1LiveStation() {
  const bzBar = document.getElementById("z1SkBuzzerBar");
  const bzText = document.getElementById("z1SkBuzzerText");
  const qBadge = document.getElementById("z1SkQBadge");
  const qText = document.getElementById("z1SkQuestionText");
  const aBox = document.getElementById("z1SkAnswerBox");
  const selA = document.getElementById("z1SelectA");
  const selB = document.getElementById("z1SelectB");
  if (!selA || !selB) return;

  const list = state.zone1.questions || DEFAULT_Z1_QUESTIONS;
  const idx = Math.min(Math.max(0, state.zone1.currentQIndex || 0), list.length - 1);
  const item = list[idx] || { q: "No questions loaded", a: "—" };
  qBadge.textContent = `Question ${idx + 1} / ${list.length}${
    state.zone1.revealed === false ? " (Hidden on Ref)" : ""
  }`;
  qText.textContent = item.q;
  aBox.textContent = `✅ Answer: ${item.a}`;

  const bz = state.zone1.buzzer || {};
  const panelA = document.getElementById("z1PanelA");
  const panelB = document.getElementById("z1PanelB");
  panelA.classList.remove("buzzed-winner");
  panelB.classList.remove("buzzed-winner");

  if (bz.lockedSide) {
    bzBar.classList.add("locked");
    bzText.textContent = `🚨 BUZZED FIRST: LANE ${bz.lockedSide} — ${bz.squadName || "Lane " + bz.lockedSide}`;
    if (bz.lockedSide === "A") panelA.classList.add("buzzed-winner");
    if (bz.lockedSide === "B") panelB.classList.add("buzzed-winner");
  } else {
    bzBar.classList.remove("locked");
    bzText.textContent = "🟢 Buzzer Open — Ready for next buzz";
  }

  const eligible = Object.values(state.squads || {}).filter((s) => s.status !== "Scored");
  const laneASq = eligible.find((s) => s.status === "Playing" && s.lane === "Lane A");
  const laneBSq = eligible.find((s) => s.status === "Playing" && s.lane === "Lane B");

  const optsHtml =
    `<option value="">— Select Squad —</option>` +
    eligible
      .map(
        (s) =>
          `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)} (${s.lane || s.status})</option>`
      )
      .join("");

  const prevA = selA.value;
  const prevB = selB.value;
  selA.innerHTML = optsHtml;
  selB.innerHTML = optsHtml;

  if (laneASq) selA.value = laneASq.id;
  else if (prevA && eligible.some((s) => s.id === prevA)) selA.value = prevA;

  if (laneBSq) selB.value = laneBSq.id;
  else if (prevB && eligible.some((s) => s.id === prevB)) selB.value = prevB;

  syncZ1PanelCounts("A", selA.value);
  syncZ1PanelCounts("B", selB.value);
}

function syncZ1PanelCounts(side, squadId) {
  const sq = squadId ? state.squads[squadId] : null;
  const raw = (sq && sq.rawInputs) || {};
  const c = raw.z1Correct || 0;
  const w = raw.z1Wrong || 0;
  const st = raw.z1Steal || 0;
  const pts = c * 15 - w * 5 + st * 10;

  document.getElementById(`z1Cnt${side}Correct`).textContent = c;
  document.getElementById(`z1Cnt${side}Wrong`).textContent = w;
  document.getElementById(`z1Cnt${side}Steal`).textContent = st;
  document.getElementById(`z1LivePts${side}`).textContent = `${pts} pts`;
}

async function applyZone1Tap(side, field, delta, advanceQuestion) {
  const squadId = document.getElementById(`z1Select${side}`).value;
  const sq = squadId ? state.squads[squadId] : null;
  if (!sq) {
    showToast(`⚠️ Select a squad for Lane ${side} first.`);
    return;
  }

  const raw = { ...(sq.rawInputs || {}) };
  if (field === "correct") raw.z1Correct = Math.max(0, (raw.z1Correct || 0) + delta);
  if (field === "wrong") raw.z1Wrong = Math.max(0, (raw.z1Wrong || 0) + delta);
  if (field === "steal") raw.z1Steal = Math.max(0, (raw.z1Steal || 0) + delta);

  const z1Pts = (raw.z1Correct || 0) * 15 - (raw.z1Wrong || 0) * 5 + (raw.z1Steal || 0) * 10;
  sq.rawInputs = raw;
  sq.z1 = z1Pts;
  sq.total = (sq.z1 || 0) + (sq.z2 || 0) + (sq.z3 || 0) + (sq.bonus || 0);

  saveLocalState();
  if (db) {
    await update(ref(db, "squads/" + sq.id), {
      z1: sq.z1,
      total: sq.total,
      rawInputs: sq.rawInputs
    });
  }

  if (advanceQuestion) {
    await stepZ1Question(1, true);
  } else {
    refreshAllViews();
  }
  showToast(`⚡ ${sq.name}: Zone 1 = ${z1Pts} pts`);
}

/* ==========================================================================
   11. STATION B: REFEREE / MC TIMER ZONE
   ========================================================================== */
function getNowMs() {
  return Date.now() + serverTimeOffset;
}

function getRemainingSeconds() {
  const t = state.timer;
  if (!t.running) return Math.max(0, Math.ceil(t.remainingSec || 0));
  return Math.max(0, Math.ceil(((t.endTime || 0) - getNowMs()) / 1000));
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function syncRefClockUI() {
  const rem = getRemainingSeconds();
  const str = formatTime(rem);
  const mainClock = document.getElementById("refClockDisplay");
  const stageClock = document.getElementById("stageClockHuge");
  const stripClock = document.getElementById("liveStripClock");
  const statusLbl = document.getElementById("refStatusLabel");

  if (mainClock) {
    mainClock.textContent = str;
    mainClock.classList.remove("warning", "danger");
    if (rem <= 10 && rem > 0) mainClock.classList.add("danger");
    else if (rem <= 30 && rem > 0) mainClock.classList.add("warning");
  }
  if (stageClock) stageClock.textContent = str;
  if (stripClock) stripClock.textContent = str;
  if (statusLbl) statusLbl.textContent = state.timer.running ? "🔴 RUNNING" : "⏸ PAUSED / READY";

  if (state.timer.running && rem === 0) {
    state.timer.running = false;
    state.timer.remainingSec = 0;
    playChime(440, 0.6);
    saveLocalState();
    if (db && activeStaffRole === "referee") {
      update(ref(db, "timer"), { running: false, remainingSec: 0 });
    }
  }
}

setInterval(syncRefClockUI, 200);

async function updateTimerState(patch) {
  state.timer = { ...state.timer, ...patch };
  syncRefClockUI();
  saveLocalState();
  if (db) {
    await set(ref(db, "timer"), state.timer);
  }
}

function setRefPreset(sec) {
  updateTimerState({ durationSec: sec, remainingSec: sec, running: false, endTime: 0 });
  showToast(`⏱️ Timer set to ${formatTime(sec)}`);
}

function startRefTimer() {
  const rem = getRemainingSeconds() || state.timer.durationSec || 120;
  updateTimerState({ running: true, remainingSec: rem, endTime: getNowMs() + rem * 1000 });
}

function pauseRefTimer() {
  if (!state.timer.running) return;
  updateTimerState({ running: false, remainingSec: getRemainingSeconds(), endTime: 0 });
}

function resetRefTimer() {
  const dur = state.timer.durationSec || 120;
  updateTimerState({ running: false, remainingSec: dur, endTime: 0 });
}

function openStageClock() {
  document.getElementById("stageOverlay").classList.add("open");
}

function closeStageClock() {
  document.getElementById("stageOverlay").classList.remove("open");
}

async function finishActiveMatch() {
  pauseRefTimer();
  const active = Object.values(state.squads || {}).filter((s) => s.status === "Playing");
  if (!active.length) {
    showToast("No squads currently marked as Playing in Lane A/B.");
    return;
  }
  for (const s of active) {
    const prevLane = s.lane || s.lastLane || "";
    s.status = "Finished";
    s.lastLane = prevLane;
    s.lane = "";
    if (db) {
      await update(ref(db, "squads/" + s.id), {
        status: "Finished",
        lane: "",
        lastLane: prevLane
      });
    }
  }
  saveLocalState();
  refreshAllViews();
  showToast(`✅ Moved ${active.length} squad(s) to Scorekeepers!`);
}

/* ==========================================================================
   12. STATION C2: MATCH SCOREKEEPER (SIDE-BY-SIDE LANE A & B + EDIT OLD SCORE)
   ========================================================================== */
function toggleScorekeeperMode(forceOldMode) {
  skEditOldMode = typeof forceOldMode === "boolean" ? forceOldMode : !skEditOldMode;
  const dualWrap = document.getElementById("skDualModeWrap");
  const oldWrap = document.getElementById("skEditOldWrap");
  const btn = document.getElementById("skToggleModeBtn");
  const heading = document.getElementById("skModeHeading");
  const desc = document.getElementById("skModeDesc");

  if (skEditOldMode) {
    dualWrap.style.display = "none";
    oldWrap.style.display = "block";
    btn.textContent = "↩ Back to Unscored Matches";
    heading.textContent = "Edit an Already-Scored Squad";
    desc.textContent = "Correction mode: only squads that already have saved scores appear here.";
  } else {
    dualWrap.style.display = "block";
    oldWrap.style.display = "none";
    btn.textContent = "✏️ Edit an Old Score";
    heading.textContent = "Finished Squads Awaiting Score";
    desc.textContent =
      "Score Lane A and Lane B side-by-side at the same time. Once saved, squads are removed from this list so you never double-score a team.";
  }
  populateScorekeeperDropdowns();
}

function populateScorekeeperDropdowns() {
  const selA = document.getElementById("skSelectA");
  const selB = document.getElementById("skSelectB");
  const emptyNotice = document.getElementById("skEmptyNotice");
  const dualFormWrap = document.getElementById("skDualFormWrap");
  if (!selA || !selB) return;

  const unscoredFinished = Object.values(state.squads || {}).filter((s) => s.status === "Finished");

  if (!unscoredFinished.length) {
    emptyNotice.style.display = "block";
    dualFormWrap.style.display = "none";
    loadedSkSquadA = "";
    loadedSkSquadB = "";
  } else {
    emptyNotice.style.display = "none";
    dualFormWrap.style.display = "block";

    const prevA = selA.value;
    const prevB = selB.value;

    const buildOpts = (excludeId) =>
      `<option value="">— None / Empty Lane —</option>` +
      unscoredFinished
        .filter((s) => !excludeId || s.id !== excludeId)
        .map(
          (s) =>
            `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)}${
              s.lastLane ? " (" + s.lastLane + ")" : ""
            }</option>`
        )
        .join("");

    const laneASq = unscoredFinished.find((s) => s.lastLane === "Lane A");
    const laneBSq = unscoredFinished.find((s) => s.lastLane === "Lane B");

    const chosenA =
      prevA && unscoredFinished.some((s) => s.id === prevA)
        ? prevA
        : laneASq
        ? laneASq.id
        : unscoredFinished[0].id;
    const chosenB =
      prevB && unscoredFinished.some((s) => s.id === prevB) && prevB !== chosenA
        ? prevB
        : laneBSq && laneBSq.id !== chosenA
        ? laneBSq.id
        : unscoredFinished.find((s) => s.id !== chosenA)?.id || "";

    selA.innerHTML = buildOpts("");
    selA.value = chosenA;
    selB.innerHTML = buildOpts(chosenA);
    selB.value = chosenB;

    // Only reload full inputs when squad changes; otherwise preserve typed Z2/Z3 fields and sync Z1 counts
    if (loadedSkSquadA !== chosenA) {
      loadDualSquadIntoCol("A");
    } else if (chosenA && state.squads[chosenA]) {
      const rawA = state.squads[chosenA].rawInputs || {};
      document.getElementById("skA_Z1Correct").value = rawA.z1Correct || 0;
      document.getElementById("skA_Z1Wrong").value = rawA.z1Wrong || 0;
      document.getElementById("skA_Z1Steal").value = rawA.z1Steal || 0;
      recalcDualPreview("A");
    }

    if (loadedSkSquadB !== chosenB) {
      loadDualSquadIntoCol("B");
    } else if (chosenB && state.squads[chosenB]) {
      const rawB = state.squads[chosenB].rawInputs || {};
      document.getElementById("skB_Z1Correct").value = rawB.z1Correct || 0;
      document.getElementById("skB_Z1Wrong").value = rawB.z1Wrong || 0;
      document.getElementById("skB_Z1Steal").value = rawB.z1Steal || 0;
      recalcDualPreview("B");
    }
  }

  const oldSel = document.getElementById("skOldSelect");
  const noScoredNotice = document.getElementById("skNoScoredNotice");
  const oldForm = document.getElementById("skEditOldForm");
  if (oldSel && noScoredNotice && oldForm) {
    const scoredSquads = Object.values(state.squads || {}).filter((s) => s.status === "Scored");
    if (!scoredSquads.length) {
      noScoredNotice.style.display = "block";
      oldForm.style.display = "none";
    } else {
      noScoredNotice.style.display = "none";
      oldForm.style.display = "block";
      const prevOld = oldSel.value;
      oldSel.innerHTML = scoredSquads
        .map(
          (s) =>
            `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)} [Saved: ${
              s.total || 0
            } pts]</option>`
        )
        .join("");
      if (prevOld && scoredSquads.some((s) => s.id === prevOld)) oldSel.value = prevOld;
      if (!skEditOldMode) loadOldSquadIntoEditor();
    }
  }
}

function loadDualSquadIntoCol(side) {
  const sel = document.getElementById(`skSelect${side}`);
  const fieldsWrap = document.getElementById(`skColFields${side}`);
  if (!sel || !fieldsWrap) return;

  if (side === "A") {
    loadedSkSquadA = sel.value;
    const selB = document.getElementById("skSelectB");
    const unscoredFinished = Object.values(state.squads || {}).filter(
      (s) => s.status === "Finished"
    );
    const prevB = selB.value;
    selB.innerHTML =
      `<option value="">— None / Empty Lane —</option>` +
      unscoredFinished
        .filter((s) => !sel.value || s.id !== sel.value)
        .map(
          (s) =>
            `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)}${
              s.lastLane ? " (" + s.lastLane + ")" : ""
            }</option>`
        )
        .join("");
    if (prevB && prevB !== sel.value && unscoredFinished.some((s) => s.id === prevB)) {
      selB.value = prevB;
    }
  } else {
    loadedSkSquadB = sel.value;
  }

  const id = sel.value;
  const sq = id ? state.squads[id] : null;
  if (!sq) {
    fieldsWrap.style.opacity = "0.45";
    fieldsWrap.style.pointerEvents = "none";
    return;
  }
  fieldsWrap.style.opacity = "1";
  fieldsWrap.style.pointerEvents = "auto";

  const raw = sq.rawInputs || {};
  document.getElementById(`sk${side}_Z1Correct`).value = raw.z1Correct || 0;
  document.getElementById(`sk${side}_Z1Wrong`).value = raw.z1Wrong || 0;
  document.getElementById(`sk${side}_Z1Steal`).value = raw.z1Steal || 0;
  document.getElementById(`sk${side}_Z2Sec`).value = raw.z2Sec || 0;
  document.getElementById(`sk${side}_Z2Faults`).value = raw.z2Faults || 0;
  document.getElementById(`sk${side}_Z2Done`).checked = raw.z2Done !== false;
  document.getElementById(`sk${side}_Z2First`).checked = !!raw.z2First;
  document.getElementById(`sk${side}_Z3Sec`).value = raw.z3Sec || 0;
  document.getElementById(`sk${side}_Z3Digits`).value = raw.z3Digits || 0;
  document.getElementById(`sk${side}_Z3Wrong`).value = raw.z3Wrong || 0;
  document.getElementById(`sk${side}_Z3Unlocked`).checked = !!raw.z3Unlocked;
  document.getElementById(`sk${side}_Z3First`).checked = !!raw.z3First;
  document.getElementById(`sk${side}_MatchWin`).value = String(raw.matchWin || 0);
  document.getElementById(`sk${side}_SunsetZone`).value = raw.sunsetZone || "none";
  recalcDualPreview(side);
}

function handleMutualExclusiveCheck(side, key) {
  const other = side === "A" ? "B" : "A";
  const meEl = document.getElementById(`sk${side}_${key}`);
  const otherEl = document.getElementById(`sk${other}_${key}`);
  if (meEl && meEl.checked && otherEl && otherEl.checked) {
    otherEl.checked = false;
    recalcDualPreview(other);
  }
  recalcDualPreview(side);
}

function handleMutualExclusiveWin(side) {
  const other = side === "A" ? "B" : "A";
  const meVal = document.getElementById(`sk${side}_MatchWin`).value;
  const otherEl = document.getElementById(`sk${other}_MatchWin`);
  if (meVal === "25" && otherEl && otherEl.value === "25") {
    otherEl.value = "0";
    recalcDualPreview(other);
  }
  recalcDualPreview(side);
}

function readScoreInputsByPrefix(prefix) {
  const z1Correct = Math.max(0, parseInt(document.getElementById(`${prefix}_Z1Correct`).value || "0", 10));
  const z1Wrong = Math.max(0, parseInt(document.getElementById(`${prefix}_Z1Wrong`).value || "0", 10));
  const z1Steal = Math.max(0, parseInt(document.getElementById(`${prefix}_Z1Steal`).value || "0", 10));

  const z2Sec = Math.max(0, parseInt(document.getElementById(`${prefix}_Z2Sec`).value || "0", 10));
  const z2Faults = Math.max(0, parseInt(document.getElementById(`${prefix}_Z2Faults`).value || "0", 10));
  const z2Done = document.getElementById(`${prefix}_Z2Done`).checked;
  const z2First = document.getElementById(`${prefix}_Z2First`).checked;

  const z3Sec = Math.max(0, parseInt(document.getElementById(`${prefix}_Z3Sec`).value || "0", 10));
  const z3Digits = Math.max(0, parseInt(document.getElementById(`${prefix}_Z3Digits`).value || "0", 10));
  const z3Wrong = Math.max(0, parseInt(document.getElementById(`${prefix}_Z3Wrong`).value || "0", 10));
  const z3Unlocked = document.getElementById(`${prefix}_Z3Unlocked`).checked;
  const z3First = document.getElementById(`${prefix}_Z3First`).checked;

  const matchWin = parseInt(document.getElementById(`${prefix}_MatchWin`).value || "0", 10);
  const sunsetZone = document.getElementById(`${prefix}_SunsetZone`).value;

  let z1 = z1Correct * 15 - z1Wrong * 5 + z1Steal * 10;

  const z2EffSec = z2Sec + z2Faults * 2;
  const z2SpeedPts = z2Done && z2EffSec > 0 ? Math.max(0, Math.floor((120 - z2EffSec) / 2)) : 0;
  let z2 = (z2Done ? 60 : 0) + z2SpeedPts + (z2First ? 15 : 0);

  const z3SpeedPts = z3Unlocked && z3Sec > 0 ? Math.max(0, Math.floor((120 - z3Sec) / 2)) : 0;
  let z3 =
    z3Digits * 15 +
    (z3Unlocked ? 15 : 0) -
    z3Wrong * 5 +
    (z3First ? 15 : 0) +
    z3SpeedPts;

  if (sunsetZone === "z1") z1 *= 2;
  if (sunsetZone === "z2") z2 *= 2;
  if (sunsetZone === "z3") z3 *= 2;

  const bonus = matchWin;
  const total = z1 + z2 + z3 + bonus;

  return {
    z1,
    z2,
    z3,
    bonus,
    total,
    rawInputs: {
      z1Correct,
      z1Wrong,
      z1Steal,
      z2Sec,
      z2Faults,
      z2Done,
      z2First,
      z3Sec,
      z3Digits,
      z3Wrong,
      z3Unlocked,
      z3First,
      matchWin,
      sunsetZone
    }
  };
}

function recalcDualPreview(side) {
  const res = readScoreInputsByPrefix(`sk${side}`);
  document.getElementById(`sk${side}_Breakdown`).textContent =
    `Z1: ${res.z1} · Z2: ${res.z2} · Z3: ${res.z3} · Bonus: ${res.bonus}`;
  document.getElementById(`sk${side}_Total`).textContent = res.total;
}

async function submitDualCalculatedScores() {
  const idA = document.getElementById("skSelectA").value;
  const idB = document.getElementById("skSelectB").value;
  const targets = [
    { id: idA, prefix: "skA" },
    { id: idB, prefix: "skB" }
  ].filter((t) => t.id && state.squads[t.id]);

  if (!targets.length) {
    showToast("⚠️ Select at least one finished squad to score.");
    return;
  }

  const savedSummaries = [];
  for (const t of targets) {
    const sq = state.squads[t.id];
    const calc = readScoreInputsByPrefix(t.prefix);
    const patch = {
      z1: calc.z1,
      z2: calc.z2,
      z3: calc.z3,
      bonus: calc.bonus,
      total: calc.total,
      rawInputs: calc.rawInputs,
      status: "Scored"
    };
    Object.assign(sq, patch);
    savedSummaries.push(`${sq.name} (${calc.total} pts)`);
    if (db) {
      await update(ref(db, "squads/" + sq.id), patch);
    }
  }

  loadedSkSquadA = "";
  loadedSkSquadB = "";
  saveLocalState();
  refreshAllViews();
  showToast(`🏆 Published: ${savedSummaries.join(" & ")}!`);
}

function loadOldSquadIntoEditor() {
  const id = document.getElementById("skOldSelect").value;
  const sq = id ? state.squads[id] : null;
  if (!sq) return;
  const raw = sq.rawInputs || {};
  document.getElementById("skOld_Z1Correct").value = raw.z1Correct || 0;
  document.getElementById("skOld_Z1Wrong").value = raw.z1Wrong || 0;
  document.getElementById("skOld_Z1Steal").value = raw.z1Steal || 0;
  document.getElementById("skOld_Z2Sec").value = raw.z2Sec || 0;
  document.getElementById("skOld_Z2Faults").value = raw.z2Faults || 0;
  document.getElementById("skOld_Z2Done").checked = raw.z2Done !== false;
  document.getElementById("skOld_Z2First").checked = !!raw.z2First;
  document.getElementById("skOld_Z3Sec").value = raw.z3Sec || 0;
  document.getElementById("skOld_Z3Digits").value = raw.z3Digits || 0;
  document.getElementById("skOld_Z3Wrong").value = raw.z3Wrong || 0;
  document.getElementById("skOld_Z3Unlocked").checked = !!raw.z3Unlocked;
  document.getElementById("skOld_Z3First").checked = !!raw.z3First;
  document.getElementById("skOld_MatchWin").value = String(raw.matchWin || 0);
  document.getElementById("skOld_SunsetZone").value = raw.sunsetZone || "none";
  recalcOldPreview();
}

function recalcOldPreview() {
  const res = readScoreInputsByPrefix("skOld");
  document.getElementById("skOld_Breakdown").textContent =
    `Z1: ${res.z1} · Z2: ${res.z2} · Z3: ${res.z3} · Bonus: ${res.bonus}`;
  document.getElementById("skOld_Total").textContent = res.total;
}

async function submitEditedOldScore() {
  const id = document.getElementById("skOldSelect").value;
  const sq = id ? state.squads[id] : null;
  if (!sq) return;

  const calc = readScoreInputsByPrefix("skOld");
  const patch = {
    z1: calc.z1,
    z2: calc.z2,
    z3: calc.z3,
    bonus: calc.bonus,
    total: calc.total,
    rawInputs: calc.rawInputs,
    status: "Scored"
  };
  Object.assign(sq, patch);
  saveLocalState();
  refreshAllViews();
  if (db) {
    await update(ref(db, "squads/" + sq.id), patch);
  }
  showToast(`💾 Updated score for ${sq.name}: ${calc.total} pts!`);
  toggleScorekeeperMode(false);
}

/* ==========================================================================
   13. ADMIN FIREBASE, DEMO SEED & BACKUP UTILITIES
   ========================================================================== */
async function saveAdminFirebaseConfig() {
  const raw = document.getElementById("adminFirebaseJson").value.trim();
  try {
    const normalized = raw
      .replace(/export\s+const\s+[a-zA-Z0-9_]+\s*=\s*/i, "")
      .replace(/const\s+[a-zA-Z0-9_]+\s*=\s*/i, "")
      .replace(/;$/, "")
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
    const parsed = JSON.parse(normalized);
    if (!parsed.apiKey || !parsed.databaseURL) {
      throw new Error("Missing apiKey or databaseURL");
    }
    localStorage.setItem(FB_OVERRIDE_KEY, JSON.stringify(parsed));
    await initFirebaseConnection();
    showToast("✅ Firebase connected live across devices!");
  } catch (e) {
    showToast("❌ Invalid config: " + e.message);
  }
}

async function clearAdminFirebaseConfig() {
  localStorage.removeItem(FB_OVERRIDE_KEY);
  document.getElementById("adminFirebaseJson").value = "";
  await initFirebaseConnection();
  showToast("↺ Cleared browser Firebase override.");
}

async function loadDemoSquads() {
  const samples = [
    {
      name: "Volt Vikings",
      captain: "Omar Khaled",
      phone: "01011112222",
      day: "Day 1 · Wed Dec 16",
      size: "Trio",
      teammate2: { name: "Nourhan Tarek", phone: "01011112223" },
      teammate3: { name: "Youssef Adel", phone: "01011112224" },
      members: "Nourhan Tarek, Youssef Adel"
    },
    {
      name: "Cache Money",
      captain: "Salma Hany",
      phone: "01033334444",
      day: "Day 1 · Wed Dec 16",
      size: "Trio",
      teammate2: { name: "Karim Ashraf", phone: "01033334445" },
      teammate3: { name: "Mariam Nabil", phone: "01033334446" },
      members: "Karim Ashraf, Mariam Nabil"
    },
    {
      name: "Binary Blizzard",
      captain: "Ziad Mahmoud",
      phone: "01055556666",
      day: "Day 1 · Wed Dec 16",
      size: "Trio",
      teammate2: { name: "Farida Sherif", phone: "01055556667" },
      teammate3: { name: "Ali Mostafa", phone: "01055556668" },
      members: "Farida Sherif, Ali Mostafa"
    }
  ];

  for (let i = 0; i < samples.length; i++) {
    const id = getNextSquadId();
    const sq = {
      id,
      ...samples[i],
      status: "Waiting",
      lane: "",
      lastLane: "",
      callNonce: 0,
      z1: 0,
      z2: 0,
      z3: 0,
      bonus: 0,
      total: 0,
      rawInputs: {},
      createdAt: Date.now() + i
    };
    state.squads[id] = sq;
    if (db) {
      await set(ref(db, "squads/" + id), sq);
    }
  }
  saveLocalState();
  refreshAllViews();
  showToast("✅ Added 3 sample Trio squads to the queue!");
}

function exportEventBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ieee-guc-winter-showdown-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function playChime(freq = 784, duration = 0.25) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, sharedAudioCtx.currentTime);
    osc.frequency.setValueAtTime(freq * 1.25, sharedAudioCtx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.22, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + duration);
  } catch {}
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

// Expose handlers globally for inline HTML onclick/oninput attributes
Object.assign(window, {
  goHome,
  showScreen,
  openMyTicket,
  toggleTheme,
  updateRegRosterFields,
  handleSquadRegister,
  handleSquadLogin,
  logoutSquadTicket,
  toggleTicketRosterEditor,
  syncTicketRosterEditorVisibility,
  saveTicketRosterUpdate,
  enableAndTestBuzz,
  acknowledgeCallUp,
  renderBuzzerPadUI,
  triggerZone1BuzzFromPad,
  triggerZone1BuzzFromTicket,
  openStaffLogin,
  selectStaffRole,
  switchStaffStation,
  unlockSelectedStation,
  exitStaffStation,
  renderQueueMarshalList,
  toggleOnDeckState,
  assignSquadToLane,
  swapOrMoveActiveLane,
  returnLaneSquadToQueue,
  finishLaneSquad,
  rebuzzLaneSquad,
  deleteSquadFromQueue,
  runManualAutoPair,
  setRefPreset,
  startRefTimer,
  pauseRefTimer,
  resetRefTimer,
  openStageClock,
  closeStageClock,
  finishActiveMatch,
  manualTriggerBuzz,
  resetZone1Buzzer,
  toggleZ1QuestionReveal,
  stepZ1Question,
  renderZone1LiveStation,
  applyZone1Tap,
  toggleScorekeeperMode,
  loadDualSquadIntoCol,
  handleMutualExclusiveCheck,
  handleMutualExclusiveWin,
  recalcDualPreview,
  submitDualCalculatedScores,
  loadOldSquadIntoEditor,
  recalcOldPreview,
  submitEditedOldScore,
  saveEditableEventInfo,
  saveZone1QuestionBank,
  resetDefaultZone1Questions,
  saveAdminFirebaseConfig,
  clearAdminFirebaseConfig,
  loadDemoSquads,
  exportEventBackup
});

window.addEventListener("DOMContentLoaded", initApp);
