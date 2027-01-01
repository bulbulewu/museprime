// Amar-AI-style feature pack for the Munajat AI Hub fork (Windows + Android).
// Self-contained: state lives in localStorage (key below). Nothing here
// talks to any server by default — the license panel endpoint is empty
// unless the user configures one, and YouTube RSS is only fetched for
// channels the user added.
import { invoke } from "@tauri-apps/api/core";
import { APP_NAME_VERSION, APP_VERSION } from "./app_brand";
import type { AccountRecord, ManagerSnapshot } from "./types";

export interface AmarCallbacks {
  rerender: () => void;
  showToast: (text: string) => void;
  openAccount: (providerId: string, uuid: string) => Promise<void> | void;
  isNativeAccount: (acc: AccountRecord) => boolean;
  sendNativeDirectPrompt: (providerId: string, uuid: string, prompt: string) => Promise<string>;
}

export type AmarTab =
  | "skills"
  | "prompts"
  | "library"
  | "teamwork"
  | "reminders"
  | "youtube"
  | "profile"
  | "settings";

interface AmarPrompt {
  id: string;
  title: string;
  body: string;
  folder: string;
  createdAtMs: number;
}

interface AmarReminder {
  id: string;
  title: string;
  time: string; // HH:MM local
  enabled: boolean;
  lastFiredDate: string;
}

interface AmarYoutubeVideo {
  id: string;
  title: string;
  published: string;
  url: string;
}

interface AmarYoutubeChannel {
  id: string; // channel UC id
  label: string;
  lastSeenVideoId: string;
  videos: AmarYoutubeVideo[];
  checkedAtMs: number;
  error: string;
}

export type AmarLicenseState = "off" | "active" | "expired" | "paused" | "invalid" | "unknown";

interface AmarState {
  profile: { name: string; business: string; audience: string; style: string; enabled: boolean };
  prompts: AmarPrompt[];
  library: AmarPrompt[];
  reminders: AmarReminder[];
  youtube: AmarYoutubeChannel[];
  favorites: string[];
  homePicture: string; // data URL, "" = none
  accent: string;
  whatsappNumber: string;
  biometricEnabled: boolean;
  license: {
    panelUrl: string;
    code: string;
    deviceId: string;
    state: AmarLicenseState;
    expiresAt: string;
    message: string;
    checkedAtMs: number;
  };
  usage: { date: string; minutes: number };
}

const STORAGE_KEY = "museprime_amar_v1";
export const AMAR_APP_VERSION = APP_VERSION;

const DEFAULT_STATE: AmarState = {
  profile: { name: "", business: "", audience: "", style: "", enabled: false },
  prompts: [],
  library: [],
  reminders: [],
  youtube: [],
  favorites: [],
  homePicture: "",
  accent: "",
  whatsappNumber: "",
  biometricEnabled: false,
  license: { panelUrl: "", code: "", deviceId: "", state: "off", expiresAt: "", message: "", checkedAtMs: 0 },
  usage: { date: "", minutes: 0 },
};

let amarState: AmarState = loadState();
let panelOpen = false;
let activeTab: AmarTab = "skills";
let composeText = "";
let composeTitle = "";
let librarySearch = "";
let libraryFolder = "all";
let libraryFolderDraft = "";
let reminderTitleDraft = "";
let reminderTimeDraft = "09:00";
let youtubeInputDraft = "";
let licenseBusy = false;
let youtubeBusy = false;
let voiceLang: "bn-BD" | "en-US" = "bn-BD";
let voiceListening = false;

// Teamwork chain state (not persisted)
let teamOrder: string[] = [];
let teamTask = "";
let teamStep = -1; // -1 idle, >=0 current account index
let teamAnswers: string[] = [];
let teamPasteDraft = "";
let teamBusy = false;

function loadState(): AmarState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw) as Partial<AmarState>;
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      profile: { ...DEFAULT_STATE.profile, ...(parsed.profile ?? {}) },
      license: { ...DEFAULT_STATE.license, ...(parsed.license ?? {}) },
      usage: { ...DEFAULT_STATE.usage, ...(parsed.usage ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(amarState));
  } catch {
    // storage full (e.g. large home picture) — keep in-memory state
  }
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function esc(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

export function isAmarPanelOpen(): boolean {
  return panelOpen;
}

export function openAmarPanel(tab: AmarTab = "skills"): void {
  panelOpen = true;
  activeTab = tab;
}

export function closeAmarPanel(): void {
  panelOpen = false;
}

// ---------------------------------------------------------------------------
// Profile auto-append
// ---------------------------------------------------------------------------

export function applyAmarProfile(text: string): string {
  const p = amarState.profile;
  if (!p.enabled) return text;
  const lines: string[] = [];
  if (p.name.trim()) lines.push(`My name: ${p.name.trim()}`);
  if (p.business.trim()) lines.push(`What I sell or do: ${p.business.trim()}`);
  if (p.audience.trim()) lines.push(`Who this is for: ${p.audience.trim()}`);
  if (p.style.trim()) lines.push(`Writing style: ${p.style.trim()}`);
  if (lines.length === 0) return text;
  return `${text.trim()}\n\n---\nAbout me:\n${lines.join("\n")}`;
}

// ---------------------------------------------------------------------------
// Favorites / home picture / accent (used by prime_hub)
// ---------------------------------------------------------------------------

export function isAmarFavorite(providerId: string, uuid: string): boolean {
  return amarState.favorites.includes(`${providerId}:${uuid}`);
}

export function toggleAmarFavorite(providerId: string, uuid: string): boolean {
  const key = `${providerId}:${uuid}`;
  if (amarState.favorites.includes(key)) {
    amarState.favorites = amarState.favorites.filter((k) => k !== key);
    saveState();
    return false;
  }
  amarState.favorites = [key, ...amarState.favorites];
  saveState();
  return true;
}

export function getAmarHomePicture(): string {
  return amarState.homePicture;
}

export function isAmarBiometricEnabled(): boolean {
  return amarState.biometricEnabled;
}

const ACCENT_CHOICES: Array<{ label: string; color: string }> = [
  { label: "Blue", color: "#2563eb" },
  { label: "Emerald", color: "#059669" },
  { label: "Violet", color: "#6d28d9" },
  { label: "Rose", color: "#e11d48" },
  { label: "Amber", color: "#d97706" },
  { label: "Cyan", color: "#0891b2" },
  { label: "Pink", color: "#ec4899" },
  { label: "Slate", color: "#64748b" },
];

function applyAccent(color: string): void {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return;
  amarState.accent = color;
  saveState();
  // Write into the existing appearance config so it survives restart and
  // matches the built-in appearance settings.
  try {
    const raw = localStorage.getItem("maam_appearance_v1");
    const cfg = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    cfg.accent = color;
    localStorage.setItem("maam_appearance_v1", JSON.stringify(cfg));
  } catch {
    // ignore
  }
  const root = document.documentElement;
  root.style.setProperty("--primary", color);
  root.style.setProperty("--accent", color);
  root.style.setProperty("--primary-soft", `${color}24`);
}

// ---------------------------------------------------------------------------
// Ready prompt / skill templates
// ---------------------------------------------------------------------------

export interface AmarSkill {
  id: string;
  title: string;
  hint: string;
  template: string;
}

export const AMAR_SKILLS: AmarSkill[] = [
  {
    id: "facebook-post",
    title: "Facebook post",
    hint: "আকর্ষণীয় ফেসবুক পোস্ট লিখুন",
    template:
      "Write an engaging Facebook post in Bangla about the topic below. Use a strong first line (hook), short paragraphs, a few relevant emojis, and end with a question or call to action. Add 3-5 hashtags.\n\nTopic:\n{{input}}",
  },
  {
    id: "fix-writing",
    title: "Fix my writing",
    hint: "লেখার ভুল ঠিক করুন",
    template:
      "Fix the grammar, spelling and flow of the text below. Keep the original meaning and language. Give the corrected version first, then a short list of what you changed.\n\nText:\n{{input}}",
  },
  {
    id: "translate-bangla",
    title: "Translate to Bangla",
    hint: "বাংলায় অনুবাদ করুন",
    template:
      "Translate the following text into natural, easy Bangla. Keep names, numbers and technical terms accurate.\n\nText:\n{{input}}",
  },
  {
    id: "translate-english",
    title: "Translate to English",
    hint: "ইংরেজিতে অনুবাদ করুন",
    template:
      "Translate the following text into natural, clear English. Keep names, numbers and technical terms accurate.\n\nText:\n{{input}}",
  },
  {
    id: "summarize",
    title: "Summarize it",
    hint: "সংক্ষেপে বলুন",
    template:
      "Summarize the following text in clear bullet points: main idea, key facts, and anything I must act on. Keep it short.\n\nText:\n{{input}}",
  },
  {
    id: "explain-simply",
    title: "Explain simply",
    hint: "সহজ করে বোঝান",
    template:
      "Explain the following simply, like I am a beginner. Use everyday examples and avoid jargon. Answer in Bangla if the text is Bangla, otherwise in English.\n\nTopic/text:\n{{input}}",
  },
  {
    id: "check-facts",
    title: "Check facts & numbers",
    hint: "তথ্য ও সংখ্যা যাচাই করুন",
    template:
      "Check the facts, numbers, dates and claims in the text below. List each claim, say whether it looks correct, wrong, or unverifiable, and explain briefly. Do not invent sources.\n\nText:\n{{input}}",
  },
  {
    id: "give-example",
    title: "Give an example",
    hint: "উদাহরণ দিন",
    template:
      "Give 3 practical, real-life examples for the following, suitable for a beginner in Bangladesh. Keep each example short.\n\nTopic:\n{{input}}",
  },
];

function skillPrompt(skill: AmarSkill, input: string): string {
  const body = skill.template.replace("{{input}}", input.trim() || "(write your text here)");
  return applyAmarProfile(body);
}

// ---------------------------------------------------------------------------
// Notifications (Rust command -> tauri-plugin-notification, Web fallback)
// ---------------------------------------------------------------------------

export async function amarNotify(title: string, body: string): Promise<void> {
  try {
    await invoke("amar_notify", { title, body });
    return;
  } catch {
    // fall through to Web Notification
  }
  try {
    if ("Notification" in window) {
      if (Notification.permission === "default") await Notification.requestPermission();
      if (Notification.permission === "granted") new Notification(title, { body });
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Biometric (Android plugin; desktop keeps PIN)
// ---------------------------------------------------------------------------

export async function amarBiometricAuthenticate(): Promise<boolean> {
  try {
    await invoke("plugin:biometric|authenticate", {
      reason: "Unlock Munajat AI Hub",
      options: {
        allowDeviceCredential: true,
        cancelTitle: "Cancel",
        fallbackTitle: "Use PIN",
        title: "Munajat AI Hub Locked",
        subtitle: "Use fingerprint to unlock",
        confirmationRequired: false,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function amarBiometricStatus(): Promise<string> {
  try {
    const res = await invoke<{ isAvailable?: boolean; biometryType?: string; error?: string }>(
      "plugin:biometric|status"
    );
    if (res?.isAvailable) return `Available (${res.biometryType || "biometric"})`;
    return res?.error ? `Not available: ${res.error}` : "Not available on this device";
  } catch {
    return "Not available (desktop uses PIN lock)";
  }
}

// ---------------------------------------------------------------------------
// License (default OFF — empty panel URL means no license, no lock)
// ---------------------------------------------------------------------------

function ensureDeviceId(): string {
  if (!amarState.license.deviceId) {
    amarState.license.deviceId =
      typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : uid();
    saveState();
  }
  return amarState.license.deviceId;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function bumpUsageMinute(): void {
  const today = todayKey();
  if (amarState.usage.date !== today) {
    amarState.usage = { date: today, minutes: 0 };
  }
  amarState.usage.minutes += 1;
  saveState();
}

export async function amarLicenseCheck(platform: string): Promise<AmarLicenseState> {
  const lic = amarState.license;
  if (!lic.panelUrl.trim()) {
    lic.state = "off";
    saveState();
    return "off";
  }
  const payload = {
    code: lic.code.trim(),
    deviceId: ensureDeviceId(),
    platform,
    appVersion: AMAR_APP_VERSION,
    model: navigator.userAgent.slice(0, 160),
    minutesUsedToday: amarState.usage.date === todayKey() ? amarState.usage.minutes : 0,
    // Never sent: accounts, passwords, chats, cookies.
  };
  try {
    const body = await invoke<string>("amar_license_check", {
      panelUrl: lic.panelUrl.trim(),
      payloadJson: JSON.stringify(payload),
    });
    const data = JSON.parse(body) as Record<string, unknown>;
    const status = String(data.status ?? (data.valid || data.active ? "active" : "invalid")).toLowerCase();
    lic.state =
      status === "active" || status === "valid"
        ? "active"
        : status === "expired"
          ? "expired"
          : status === "paused"
            ? "paused"
            : "invalid";
    lic.expiresAt = String(data.expiresAt ?? data.expires_at ?? "");
    lic.message = String(data.message ?? "");
  } catch (err) {
    // Panel unreachable: do not lock the user out.
    lic.state = "unknown";
    lic.message = err instanceof Error ? err.message : String(err);
  }
  lic.checkedAtMs = Date.now();
  saveState();
  return lic.state;
}

export function amarLicenseGateActive(): boolean {
  const lic = amarState.license;
  if (!lic.panelUrl.trim()) return false;
  return lic.state === "expired" || lic.state === "paused" || lic.state === "invalid";
}

// ---------------------------------------------------------------------------
// Background work: reminders, YouTube checks, usage minutes, biometric auto
// ---------------------------------------------------------------------------

let backgroundStarted = false;
let lastYoutubeCheckMs = 0;

export function startAmarBackground(platform: string, onChange: () => void): void {
  if (backgroundStarted) return;
  backgroundStarted = true;
  window.addEventListener("amar-biometric-request", () => {
    void amarBiometricAuthenticate().then((ok) => {
      if (ok) window.dispatchEvent(new CustomEvent("amar-biometric-unlock"));
    });
  });
  // License heartbeat on start (only when a panel is configured).
  if (amarState.license.panelUrl.trim()) {
    void amarLicenseCheck(platform).then(() => onChange());
  }
  window.setInterval(() => {
    bumpUsageMinute();
    checkReminders();
    // YouTube: check at most every 30 minutes while the app runs.
    if (amarState.youtube.length > 0 && Date.now() - lastYoutubeCheckMs > 30 * 60 * 1000) {
      lastYoutubeCheckMs = Date.now();
      void checkAllYoutube(false).then((changed) => {
        if (changed) onChange();
      });
    }
    maybeAutoBiometric();
  }, 60 * 1000);
  // First reminder/biometric pass shortly after launch.
  window.setTimeout(() => {
    checkReminders();
    maybeAutoBiometric();
  }, 1500);
}

function checkReminders(): void {
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const today = todayKey();
  let changed = false;
  for (const r of amarState.reminders) {
    if (r.enabled && r.time === hhmm && r.lastFiredDate !== today) {
      r.lastFiredDate = today;
      changed = true;
      void amarNotify("Munajat AI Hub Reminder", r.title);
    }
  }
  if (changed) saveState();
}

let biometricAttemptedForLock = false;

function maybeAutoBiometric(): void {
  const locked = Boolean(document.querySelector(".ph-lock-overlay"));
  if (!locked) {
    biometricAttemptedForLock = false;
    return;
  }
  if (!amarState.biometricEnabled || biometricAttemptedForLock) return;
  biometricAttemptedForLock = true;
  void amarBiometricAuthenticate().then((ok) => {
    if (ok) window.dispatchEvent(new CustomEvent("amar-biometric-unlock"));
  });
}

// ---------------------------------------------------------------------------
// YouTube RSS
// ---------------------------------------------------------------------------

function parseChannelId(input: string): string {
  const clean = input.trim();
  const direct = clean.match(/UC[0-9A-Za-z_-]{20,}/);
  return direct ? direct[0] : "";
}

async function fetchChannelVideos(channelId: string): Promise<AmarYoutubeVideo[]> {
  const xml = await invoke<string>("amar_youtube_feed", { channelId });
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const entries = Array.from(doc.getElementsByTagName("entry")).slice(0, 10);
  return entries.map((entry) => {
    const id =
      entry.getElementsByTagName("yt:videoId")[0]?.textContent?.trim() ||
      entry.getElementsByTagName("id")[0]?.textContent?.trim() ||
      "";
    const title = entry.getElementsByTagName("title")[0]?.textContent?.trim() || "(untitled)";
    const published = entry.getElementsByTagName("published")[0]?.textContent?.trim() || "";
    const link = entry.getElementsByTagName("link")[0]?.getAttribute("href") || "";
    return { id, title, published, url: link || (id ? `https://www.youtube.com/watch?v=${id}` : "") };
  });
}

async function checkAllYoutube(notifyNew: boolean): Promise<boolean> {
  let changed = false;
  for (const ch of amarState.youtube) {
    try {
      const videos = await fetchChannelVideos(ch.id);
      const newest = videos[0];
      if (newest && ch.lastSeenVideoId && newest.id !== ch.lastSeenVideoId) {
        void amarNotify("New YouTube video", `${ch.label || ch.id}: ${newest.title}`);
        changed = true;
      } else if (notifyNew && newest) {
        changed = true;
      }
      if (newest) ch.lastSeenVideoId = newest.id;
      ch.videos = videos;
      ch.error = "";
      ch.checkedAtMs = Date.now();
      changed = true;
    } catch (err) {
      ch.error = err instanceof Error ? err.message : String(err);
      ch.checkedAtMs = Date.now();
      changed = true;
    }
  }
  if (changed) saveState();
  return changed;
}

// ---------------------------------------------------------------------------
// Panel UI
// ---------------------------------------------------------------------------

const TAB_LABELS: Array<{ id: AmarTab; label: string }> = [
  { id: "skills", label: "Skills" },
  { id: "prompts", label: "My Prompts" },
  { id: "library", label: "Library" },
  { id: "teamwork", label: "Teamwork" },
  { id: "reminders", label: "Reminders" },
  { id: "youtube", label: "YouTube" },
  { id: "profile", label: "My Profile" },
  { id: "settings", label: "Settings" },
];

function accountKey(acc: AccountRecord): string {
  return `${acc.providerId}:${acc.uuid}`;
}

function renderComposeBox(placeholder: string): string {
  return `
    <textarea id="amar-compose" class="amar-textarea" rows="4" placeholder="${esc(placeholder)}">${esc(composeText)}</textarea>
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn" data-amar-voice="1" type="button">${voiceListening ? "⏹ Stop voice" : "🎙 Voice typing"}</button>
      <button class="amar-btn ${voiceLang === "bn-BD" ? "is-active" : ""}" data-amar-voice-lang="bn-BD" type="button">বাংলা</button>
      <button class="amar-btn ${voiceLang === "en-US" ? "is-active" : ""}" data-amar-voice-lang="en-US" type="button">English</button>
      <button class="amar-btn" data-amar-copy-compose="1" type="button">Copy (with profile)</button>
      <button class="amar-btn" data-amar-clear-compose="1" type="button">Clear</button>
    </div>
  `;
}

function renderSkillsTab(): string {
  return `
    <p class="amar-sub">Write or paste your text, then tap a skill. The ready prompt is copied — paste it into any AI account.</p>
    ${renderComposeBox("Type or paste your text here… (voice typing works too)")}
    <div class="amar-grid">
      ${AMAR_SKILLS.map(
        (s) => `
        <button class="amar-card-btn" data-amar-skill="${esc(s.id)}" type="button">
          <span class="amar-card-title">${esc(s.title)}</span>
          <span class="amar-card-sub">${esc(s.hint)}</span>
        </button>`
      ).join("")}
    </div>
  `;
}

function renderPromptList(items: AmarPrompt[], kind: "prompts" | "library"): string {
  if (items.length === 0) {
    return `<div class="amar-empty">Nothing saved yet. Write above and tap Save.</div>`;
  }
  return `<div class="amar-list">${items
    .map(
      (item) => `
      <div class="amar-item">
        <div class="amar-item-main">
          <div class="amar-item-title">${esc(item.title)}${item.folder ? ` <span class="amar-pill">${esc(item.folder)}</span>` : ""}</div>
          <div class="amar-item-body">${esc(item.body.slice(0, 180))}</div>
        </div>
        <div class="amar-item-actions">
          <button class="amar-btn amar-btn-sm" data-amar-use="${kind}:${esc(item.id)}" type="button">Use</button>
          <button class="amar-btn amar-btn-sm" data-amar-copy-item="${kind}:${esc(item.id)}" type="button">Copy</button>
          <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-delete-item="${kind}:${esc(item.id)}" type="button">Delete</button>
        </div>
      </div>`
    )
    .join("")}</div>`;
}

function renderPromptsTab(): string {
  return `
    <p class="amar-sub">Your own ready prompts. Saved on this device.</p>
    ${renderComposeBox("Write a prompt you reuse often…")}
    <div class="amar-row">
      <input id="amar-compose-title" class="amar-input" placeholder="Prompt title" value="${esc(composeTitle)}" />
      <input id="amar-folder-draft" class="amar-input" placeholder="Folder (optional)" value="${esc(libraryFolderDraft)}" />
      <button class="amar-btn amar-btn-primary" data-amar-save-prompt="1" type="button">Save prompt</button>
    </div>
    ${renderPromptList(amarState.prompts, "prompts")}
  `;
}

function renderLibraryTab(): string {
  const folders = Array.from(new Set(amarState.library.map((i) => i.folder).filter(Boolean)));
  const q = librarySearch.trim().toLowerCase();
  const items = amarState.library.filter((i) => {
    if (libraryFolder !== "all" && i.folder !== libraryFolder) return false;
    if (!q) return true;
    return `${i.title} ${i.body} ${i.folder}`.toLowerCase().includes(q);
  });
  return `
    <p class="amar-sub">Save copied AI answers and useful texts, with folders and search. Saved on this device.</p>
    ${renderComposeBox("Paste a text to keep…")}
    <div class="amar-row">
      <input id="amar-compose-title" class="amar-input" placeholder="Title" value="${esc(composeTitle)}" />
      <input id="amar-folder-draft" class="amar-input" placeholder="Folder, e.g. Facebook" value="${esc(libraryFolderDraft)}" />
      <button class="amar-btn" data-amar-paste-clipboard="1" type="button">Paste clipboard</button>
      <button class="amar-btn amar-btn-primary" data-amar-save-library="1" type="button">Save to Library</button>
    </div>
    <div class="amar-row">
      <input id="amar-library-search" class="amar-input" placeholder="Search your saved texts" value="${esc(librarySearch)}" />
      <select id="amar-library-folder" class="amar-input amar-select">
        <option value="all" ${libraryFolder === "all" ? "selected" : ""}>All folders</option>
        ${folders.map((f) => `<option value="${esc(f)}" ${libraryFolder === f ? "selected" : ""}>${esc(f)}</option>`).join("")}
      </select>
    </div>
    ${renderPromptList(items, "library")}
  `;
}

function renderTeamworkTab(state: ManagerSnapshot): string {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  const ordered = teamOrder
    .map((key) => state.accounts.find((a) => accountKey(a) === key))
    .filter((a): a is AccountRecord => Boolean(a));
  const current = teamStep >= 0 ? ordered[teamStep] : undefined;
  return `
    <p class="amar-sub">AI teamwork: accounts work one after another. Each next AI checks and improves the previous answer.</p>
    <div class="amar-section-title">1 · Choose accounts in order (${teamOrder.length})</div>
    <div class="amar-chip-grid">
      ${state.accounts
        .map((acc) => {
          const key = accountKey(acc);
          const idx = teamOrder.indexOf(key);
          const prov = providerMap.get(acc.providerId);
          return `<button class="amar-chip ${idx >= 0 ? "is-selected" : ""}" data-amar-team-toggle="${esc(key)}" type="button">${idx >= 0 ? `${idx + 1}. ` : ""}${esc(acc.alias)} · ${esc(prov?.shortName || acc.providerId)}</button>`;
        })
        .join("") || `<div class="amar-empty">Add an AI account first.</div>`}
    </div>
    <div class="amar-section-title">2 · Task</div>
    <textarea id="amar-team-task" class="amar-textarea" rows="3" placeholder="What should the team do?">${esc(teamTask)}</textarea>
    <div class="amar-row">
      <button class="amar-btn amar-btn-primary" data-amar-team-start="1" type="button" ${teamBusy || teamOrder.length === 0 || !teamTask.trim() ? "disabled" : ""}>${teamBusy ? "Working…" : "Start teamwork"}</button>
      <button class="amar-btn" data-amar-team-reset="1" type="button">Reset</button>
    </div>
    ${
      teamStep >= 0 && current
        ? `
      <div class="amar-section-title">3 · Step ${teamStep + 1} of ${ordered.length}: ${esc(current.alias)}</div>
      <p class="amar-sub">The prompt is copied. Open the account, paste, send — then copy the AI's answer and paste it below.</p>
      <div class="amar-row">
        <button class="amar-btn" data-amar-team-open="1" type="button">Open ${esc(current.alias)} (copy prompt)</button>
      </div>
      <textarea id="amar-team-paste" class="amar-textarea" rows="4" placeholder="Paste this AI's answer here…">${esc(teamPasteDraft)}</textarea>
      <div class="amar-row">
        <button class="amar-btn amar-btn-primary" data-amar-team-next="1" type="button" ${teamBusy ? "disabled" : ""}>${teamStep + 1 >= ordered.length ? "Finish" : "Next AI →"}</button>
      </div>`
        : ""
    }
    ${
      teamAnswers.length > 0
        ? `
      <div class="amar-section-title">Answers so far</div>
      <div class="amar-list">
        ${teamAnswers
          .map(
            (ans, i) => `
          <div class="amar-item"><div class="amar-item-main">
            <div class="amar-item-title">Step ${i + 1}${ordered[i] ? ` · ${esc(ordered[i].alias)}` : ""}</div>
            <div class="amar-item-body">${esc(ans.slice(0, 400))}</div>
          </div></div>`
          )
          .join("")}
      </div>
      <div class="amar-row">
        <button class="amar-btn" data-amar-team-copy-final="1" type="button">Copy final answer</button>
        <button class="amar-btn" data-amar-team-save-final="1" type="button">Save final to Library</button>
      </div>`
        : ""
    }
  `;
}

function renderRemindersTab(): string {
  return `
    <p class="amar-sub">Daily reminders. You get a notification at the set time while Munajat AI Hub is running.</p>
    <div class="amar-row">
      <input id="amar-reminder-title" class="amar-input" placeholder="Reminder, e.g. Post on Facebook" value="${esc(reminderTitleDraft)}" />
      <input id="amar-reminder-time" class="amar-input amar-time" type="time" value="${esc(reminderTimeDraft)}" />
      <button class="amar-btn amar-btn-primary" data-amar-reminder-add="1" type="button">Add</button>
    </div>
    <div class="amar-list">
      ${
        amarState.reminders.length === 0
          ? `<div class="amar-empty">No reminders yet.</div>`
          : amarState.reminders
              .map(
                (r) => `
        <div class="amar-item">
          <div class="amar-item-main">
            <div class="amar-item-title">${esc(r.time)} · ${esc(r.title)}</div>
            <div class="amar-item-body">Every day${r.lastFiredDate ? ` · last ${esc(r.lastFiredDate)}` : ""}</div>
          </div>
          <div class="amar-item-actions">
            <button class="amar-btn amar-btn-sm ${r.enabled ? "is-active" : ""}" data-amar-reminder-toggle="${esc(r.id)}" type="button">${r.enabled ? "On" : "Off"}</button>
            <button class="amar-btn amar-btn-sm" data-amar-reminder-test="${esc(r.id)}" type="button">Test</button>
            <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-reminder-delete="${esc(r.id)}" type="button">Delete</button>
          </div>
        </div>`
              )
              .join("")
      }
    </div>
  `;
}

function renderYoutubeTab(): string {
  return `
    <p class="amar-sub">Add a YouTube channel (paste channel link or UC… ID). New videos are listed here and notified while the app runs.</p>
    <div class="amar-row">
      <input id="amar-youtube-input" class="amar-input" placeholder="https://www.youtube.com/channel/UC…" value="${esc(youtubeInputDraft)}" />
      <button class="amar-btn amar-btn-primary" data-amar-youtube-add="1" type="button" ${youtubeBusy ? "disabled" : ""}>Add channel</button>
      <button class="amar-btn" data-amar-youtube-check="1" type="button" ${youtubeBusy || amarState.youtube.length === 0 ? "disabled" : ""}>${youtubeBusy ? "Checking…" : "Check now"}</button>
    </div>
    ${
      amarState.youtube.length === 0
        ? `<div class="amar-empty">No channels yet.</div>`
        : amarState.youtube
            .map(
              (ch) => `
      <div class="amar-section-title">${esc(ch.label || ch.id)}
        <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-youtube-delete="${esc(ch.id)}" type="button">Remove</button>
      </div>
      ${ch.error ? `<div class="amar-error">${esc(ch.error)}</div>` : ""}
      <div class="amar-list">
        ${ch.videos
          .map(
            (v) => `
          <div class="amar-item"><div class="amar-item-main">
            <div class="amar-item-title">${esc(v.title)}</div>
            <div class="amar-item-body">${esc(v.published.slice(0, 10))}</div>
          </div>
          <div class="amar-item-actions">
            <button class="amar-btn amar-btn-sm" data-amar-open-url="${esc(v.url)}" type="button">Watch</button>
          </div></div>`
          )
          .join("") || `<div class="amar-empty">No videos loaded yet — tap Check now.</div>`}
      </div>`
            )
            .join("")
    }
  `;
}

function renderProfileTab(): string {
  const p = amarState.profile;
  return `
    <p class="amar-sub">Fill once. When enabled, this is added to skill prompts, teamwork tasks and copied prompts.</p>
    <label class="amar-field"><span>Your name</span>
      <input id="amar-profile-name" class="amar-input" value="${esc(p.name)}" placeholder="e.g. Bulbul Ahmed" /></label>
    <label class="amar-field"><span>What you sell or do</span>
      <input id="amar-profile-business" class="amar-input" value="${esc(p.business)}" placeholder="e.g. Stock images and videos" /></label>
    <label class="amar-field"><span>Who it is for</span>
      <input id="amar-profile-audience" class="amar-input" value="${esc(p.audience)}" placeholder="e.g. Buyers in USA and Europe" /></label>
    <label class="amar-field"><span>Writing style</span>
      <input id="amar-profile-style" class="amar-input" value="${esc(p.style)}" placeholder="e.g. Friendly and short, Bangla" /></label>
    <div class="amar-row">
      <button class="amar-btn ${p.enabled ? "is-active" : ""}" data-amar-profile-toggle="1" type="button">Auto-add to prompts: ${p.enabled ? "On" : "Off"}</button>
      <button class="amar-btn amar-btn-primary" data-amar-profile-save="1" type="button">Save profile</button>
    </div>
  `;
}

function renderSettingsTab(state: ManagerSnapshot): string {
  const lic = amarState.license;
  const licLabel =
    lic.state === "off"
      ? "Off (no panel configured — app works without a license)"
      : `${lic.state}${lic.expiresAt ? ` · expires ${lic.expiresAt}` : ""}${lic.message ? ` · ${lic.message}` : ""}`;
  return `
    <div class="amar-section-title">Fingerprint lock (Android)</div>
    <p class="amar-sub">On Android, unlock with fingerprint instead of typing the PIN. On Windows the PIN lock stays. Set a Privacy PIN first, then turn this on.</p>
    <div class="amar-row">
      <button class="amar-btn ${amarState.biometricEnabled ? "is-active" : ""}" data-amar-biometric-toggle="1" type="button">Fingerprint unlock: ${amarState.biometricEnabled ? "On" : "Off"}</button>
      <button class="amar-btn" data-amar-biometric-test="1" type="button">Test fingerprint</button>
      <span class="amar-sub" id="amar-biometric-status"></span>
    </div>

    <div class="amar-section-title">Home picture & color theme</div>
    ${
      amarState.homePicture
        ? `<img class="amar-home-preview" src="${amarState.homePicture}" alt="Home picture" />`
        : `<p class="amar-sub">No home picture. It shows at the top of Home.</p>`
    }
    <div class="amar-row">
      <label class="amar-btn">Choose picture<input id="amar-home-picture" type="file" accept="image/*" hidden /></label>
      ${amarState.homePicture ? `<button class="amar-btn amar-btn-danger" data-amar-home-picture-remove="1" type="button">Remove picture</button>` : ""}
    </div>
    <div class="amar-row amar-row-wrap">
      ${ACCENT_CHOICES.map(
        (c) =>
          `<button class="amar-swatch ${amarState.accent === c.color ? "is-active" : ""}" data-amar-accent="${c.color}" title="${esc(c.label)}" style="background:${c.color}" type="button" aria-label="${esc(c.label)}"></button>`
      ).join("")}
    </div>

    <div class="amar-section-title">WhatsApp help</div>
    <div class="amar-row">
      <input id="amar-whatsapp-number" class="amar-input" placeholder="WhatsApp number with country code, e.g. 8801…" value="${esc(amarState.whatsappNumber)}" />
      <button class="amar-btn" data-amar-whatsapp-save="1" type="button">Save</button>
      <button class="amar-btn amar-btn-primary" data-amar-whatsapp-open="1" type="button">Get help on WhatsApp</button>
    </div>

    <div class="amar-section-title">License</div>
    <p class="amar-sub">Status: ${esc(licLabel)}</p>
    <p class="amar-sub">Leave the panel URL empty to use Munajat AI Hub without any license. With a panel, activation is device-bound; only device ID, platform, app version, model and minutes used per day are reported — never accounts, passwords or chats.</p>
    <label class="amar-field"><span>Panel URL</span>
      <input id="amar-license-panel" class="amar-input" placeholder="https://your-panel.example.com/api/app/" value="${esc(lic.panelUrl)}" /></label>
    <label class="amar-field"><span>License code</span>
      <input id="amar-license-code" class="amar-input" placeholder="XXXX-XXXX-XXXX-XXXX" value="${esc(lic.code)}" /></label>
    <div class="amar-row">
      <button class="amar-btn amar-btn-primary" data-amar-license-activate="1" type="button" ${licenseBusy ? "disabled" : ""}>${licenseBusy ? "Checking…" : "Activate / Check"}</button>
      <span class="amar-sub">Device: ${esc(ensureDeviceId().slice(0, 8))}… · Platform: ${esc(state.platform)} · v${AMAR_APP_VERSION}</span>
    </div>
  `;
}

export function renderAmarPanel(state: ManagerSnapshot): string {
  if (!panelOpen) return "";
  const body =
    activeTab === "skills"
      ? renderSkillsTab()
      : activeTab === "prompts"
        ? renderPromptsTab()
        : activeTab === "library"
          ? renderLibraryTab()
          : activeTab === "teamwork"
            ? renderTeamworkTab(state)
            : activeTab === "reminders"
              ? renderRemindersTab()
              : activeTab === "youtube"
                ? renderYoutubeTab()
                : activeTab === "profile"
                  ? renderProfileTab()
                  : renderSettingsTab(state);
  return `
    <div class="amar-backdrop" data-amar-close="1" role="dialog" aria-modal="true" aria-label="Munajat AI Hub Tools">
      <div class="amar-panel" data-amar-stop="1">
        <div class="amar-head">
          <div>
            <div class="amar-title">Tools</div>
            <div class="amar-sub"><b>${APP_NAME_VERSION}</b></div>
            <div class="amar-sub">Skills · Prompts · Library · Teamwork · Reminders</div>
          </div>
          <button class="amar-icon-btn" data-amar-close-btn="1" type="button" aria-label="Close">✕</button>
        </div>
        <div class="amar-tabs" role="tablist">
          ${TAB_LABELS.map(
            (t) =>
              `<button class="amar-tab ${activeTab === t.id ? "active" : ""}" data-amar-tab="${t.id}" type="button" role="tab">${esc(t.label)}</button>`
          ).join("")}
        </div>
        <div class="amar-body">${body}</div>
      </div>
    </div>
  `;
}

export function renderAmarLicenseGate(): string {
  if (!amarLicenseGateActive()) return "";
  const lic = amarState.license;
  const title =
    lic.state === "expired"
      ? "Your license has expired"
      : lic.state === "paused"
        ? "This license is paused"
        : "License not valid on this device";
  return `
    <div class="amar-backdrop amar-gate" role="dialog" aria-modal="true" aria-label="License">
      <div class="amar-panel amar-gate-panel">
        <div class="amar-title">${esc(title)}</div>
        <p class="amar-sub">${esc(lic.message || "Enter a valid license code to continue, or clear the panel URL in Tools → Settings if this is your own build.")}</p>
        <div class="amar-row">
          <button class="amar-btn amar-btn-primary" data-amar-gate-open="1" type="button">Enter license code</button>
        </div>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Event bindings
// ---------------------------------------------------------------------------

function teamPromptForStep(step: number): string {
  if (step === 0) {
    return applyAmarProfile(teamTask.trim());
  }
  const prev = teamAnswers[step - 1] ?? "";
  return applyAmarProfile(
    `Task:\n${teamTask.trim()}\n\nThe previous AI answered:\n---\n${prev}\n---\nCheck this answer carefully: fix mistakes, check facts and numbers, improve clarity, and give the final improved version. Keep what is good.`
  );
}

export function bindAmarEvents(state: ManagerSnapshot, cb: AmarCallbacks): void {
  const rerender = () => cb.rerender();

  document.querySelectorAll<HTMLElement>("[data-amar-close]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target === el) {
        closeAmarPanel();
        rerender();
      }
    });
  });
  document.querySelector("[data-amar-close-btn]")?.addEventListener("click", () => {
    closeAmarPanel();
    rerender();
  });
  document.querySelector("[data-amar-gate-open]")?.addEventListener("click", () => {
    openAmarPanel("settings");
    rerender();
  });
  document.querySelectorAll<HTMLElement>("[data-amar-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = (btn.dataset.amarTab as AmarTab) || "skills";
      rerender();
    });
  });

  // Compose box (shared by Skills / Prompts / Library)
  const composeEl = document.querySelector<HTMLTextAreaElement>("#amar-compose");
  composeEl?.addEventListener("input", () => {
    composeText = composeEl.value;
  });
  const titleEl = document.querySelector<HTMLInputElement>("#amar-compose-title");
  titleEl?.addEventListener("input", () => {
    composeTitle = titleEl.value;
  });
  const folderEl = document.querySelector<HTMLInputElement>("#amar-folder-draft");
  folderEl?.addEventListener("input", () => {
    libraryFolderDraft = folderEl.value;
  });

  document.querySelector("[data-amar-clear-compose]")?.addEventListener("click", () => {
    composeText = "";
    rerender();
  });
  document.querySelector("[data-amar-copy-compose]")?.addEventListener("click", async () => {
    const ok = await copyText(applyAmarProfile(composeText));
    cb.showToast(ok ? "Copied — paste into any AI" : "Copy failed");
  });

  // Voice typing (Web Speech API where available)
  document.querySelectorAll<HTMLElement>("[data-amar-voice-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      voiceLang = btn.dataset.amarVoiceLang === "en-US" ? "en-US" : "bn-BD";
      rerender();
    });
  });
  document.querySelector("[data-amar-voice]")?.addEventListener("click", () => {
    const w = window as unknown as Record<string, unknown>;
    const Rec = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onend: (() => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;
    if (!Rec) {
      cb.showToast("Voice typing is not available in this WebView — use your keyboard mic");
      return;
    }
    if (voiceListening) return;
    const rec = new Rec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.continuous = false;
    voiceListening = true;
    rerender();
    rec.onresult = (ev) => {
      let text = "";
      for (let i = 0; i < ev.results.length; i += 1) {
        text += ev.results[i][0]?.transcript ?? "";
      }
      if (text.trim()) {
        composeText = composeText.trim() ? `${composeText.trim()} ${text.trim()}` : text.trim();
      }
    };
    rec.onend = () => {
      voiceListening = false;
      rerender();
    };
    rec.onerror = () => {
      voiceListening = false;
      cb.showToast("Voice typing stopped — check microphone permission");
      rerender();
    };
    try {
      rec.start();
    } catch {
      voiceListening = false;
      rerender();
    }
  });

  // Skills
  document.querySelectorAll<HTMLElement>("[data-amar-skill]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const skill = AMAR_SKILLS.find((s) => s.id === btn.dataset.amarSkill);
      if (!skill) return;
      const prompt = skillPrompt(skill, composeText);
      composeText = prompt;
      const ok = await copyText(prompt);
      cb.showToast(ok ? `${skill.title} prompt copied — paste into any AI` : "Copy failed");
      rerender();
    });
  });

  // Save prompt / library item
  const saveItem = (kind: "prompts" | "library") => {
    const body = composeText.trim();
    if (!body) {
      cb.showToast("Write something first");
      return;
    }
    const item: AmarPrompt = {
      id: uid(),
      title: composeTitle.trim() || body.slice(0, 48),
      body,
      folder: libraryFolderDraft.trim(),
      createdAtMs: Date.now(),
    };
    if (kind === "prompts") amarState.prompts = [item, ...amarState.prompts];
    else amarState.library = [item, ...amarState.library];
    saveState();
    composeTitle = "";
    cb.showToast(kind === "prompts" ? "Prompt saved" : "Saved to Library");
    rerender();
  };
  document.querySelector("[data-amar-save-prompt]")?.addEventListener("click", () => saveItem("prompts"));
  document.querySelector("[data-amar-save-library]")?.addEventListener("click", () => saveItem("library"));
  document.querySelector("[data-amar-paste-clipboard]")?.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        composeText = text;
        cb.showToast("Clipboard pasted");
        rerender();
      } else {
        cb.showToast("Clipboard is empty");
      }
    } catch {
      cb.showToast("Clipboard read not allowed — paste manually");
    }
  });

  const findItem = (spec: string): { kind: "prompts" | "library"; item: AmarPrompt } | null => {
    const [kind, id] = spec.split(/:(.+)/).filter(Boolean);
    const list = kind === "prompts" ? amarState.prompts : amarState.library;
    const item = list.find((i) => i.id === id);
    return item ? { kind: kind as "prompts" | "library", item } : null;
  };
  document.querySelectorAll<HTMLElement>("[data-amar-use]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = findItem(btn.dataset.amarUse || "");
      if (!found) return;
      composeText = found.item.body;
      composeTitle = found.item.title;
      rerender();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-copy-item]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const found = findItem(btn.dataset.amarCopyItem || "");
      if (!found) return;
      const ok = await copyText(applyAmarProfile(found.item.body));
      cb.showToast(ok ? "Copied — paste into any AI" : "Copy failed");
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-delete-item]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = findItem(btn.dataset.amarDeleteItem || "");
      if (!found) return;
      if (found.kind === "prompts") amarState.prompts = amarState.prompts.filter((i) => i.id !== found.item.id);
      else amarState.library = amarState.library.filter((i) => i.id !== found.item.id);
      saveState();
      rerender();
    });
  });

  const searchEl = document.querySelector<HTMLInputElement>("#amar-library-search");
  searchEl?.addEventListener("input", () => {
    librarySearch = searchEl.value;
    // Re-render but keep focus in the search box.
    rerender();
    const next = document.querySelector<HTMLInputElement>("#amar-library-search");
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });
  const folderSel = document.querySelector<HTMLSelectElement>("#amar-library-folder");
  folderSel?.addEventListener("change", () => {
    libraryFolder = folderSel.value;
    rerender();
  });

  // Teamwork
  document.querySelectorAll<HTMLElement>("[data-amar-team-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.amarTeamToggle || "";
      if (teamOrder.includes(key)) teamOrder = teamOrder.filter((k) => k !== key);
      else teamOrder = [...teamOrder, key];
      rerender();
    });
  });
  const teamTaskEl = document.querySelector<HTMLTextAreaElement>("#amar-team-task");
  teamTaskEl?.addEventListener("input", () => {
    teamTask = teamTaskEl.value;
    const startBtn = document.querySelector<HTMLButtonElement>("[data-amar-team-start]");
    if (startBtn) startBtn.disabled = teamBusy || teamOrder.length === 0 || !teamTask.trim();
  });
  const teamPasteEl = document.querySelector<HTMLTextAreaElement>("#amar-team-paste");
  teamPasteEl?.addEventListener("input", () => {
    teamPasteDraft = teamPasteEl.value;
  });

  const orderedAccounts = (): AccountRecord[] =>
    teamOrder
      .map((key) => state.accounts.find((a) => accountKey(a) === key))
      .filter((a): a is AccountRecord => Boolean(a));

  const runTeamStep = async (step: number): Promise<void> => {
    const ordered = orderedAccounts();
    const acc = ordered[step];
    if (!acc) return;
    teamStep = step;
    teamPasteDraft = "";
    const prompt = teamPromptForStep(step);
    await copyText(prompt);
    if (cb.isNativeAccount(acc)) {
      teamBusy = true;
      rerender();
      try {
        const reply = await cb.sendNativeDirectPrompt(acc.providerId, acc.uuid, prompt);
        if (reply.trim()) {
          teamAnswers[step] = reply.trim();
          teamBusy = false;
          if (step + 1 < ordered.length) {
            await runTeamStep(step + 1);
            return;
          }
          teamStep = -1;
          cb.showToast("Teamwork finished");
          rerender();
          return;
        }
      } catch {
        // fall through to manual paste flow
      }
      teamBusy = false;
    }
    rerender();
  };

  document.querySelector("[data-amar-team-start]")?.addEventListener("click", () => {
    if (teamOrder.length === 0 || !teamTask.trim() || teamBusy) return;
    teamAnswers = [];
    void runTeamStep(0);
  });
  document.querySelector("[data-amar-team-reset]")?.addEventListener("click", () => {
    teamStep = -1;
    teamAnswers = [];
    teamPasteDraft = "";
    teamBusy = false;
    rerender();
  });
  document.querySelector("[data-amar-team-open]")?.addEventListener("click", async () => {
    const ordered = orderedAccounts();
    const acc = ordered[teamStep];
    if (!acc) return;
    await copyText(teamPromptForStep(teamStep));
    cb.showToast("Prompt copied — paste and send");
    closeAmarPanel();
    void cb.openAccount(acc.providerId, acc.uuid);
    rerender();
  });
  document.querySelector("[data-amar-team-next]")?.addEventListener("click", () => {
    const ordered = orderedAccounts();
    if (teamStep < 0) return;
    const answer = teamPasteDraft.trim();
    if (!answer) {
      cb.showToast("Paste this AI's answer first");
      return;
    }
    teamAnswers[teamStep] = answer;
    teamPasteDraft = "";
    if (teamStep + 1 < ordered.length) {
      void runTeamStep(teamStep + 1);
    } else {
      teamStep = -1;
      cb.showToast("Teamwork finished — final answer ready");
      rerender();
    }
  });
  document.querySelector("[data-amar-team-copy-final]")?.addEventListener("click", async () => {
    const final = teamAnswers[teamAnswers.length - 1] ?? "";
    const ok = await copyText(final);
    cb.showToast(ok ? "Final answer copied" : "Copy failed");
  });
  document.querySelector("[data-amar-team-save-final]")?.addEventListener("click", () => {
    const final = teamAnswers[teamAnswers.length - 1] ?? "";
    if (!final) return;
    amarState.library = [
      {
        id: uid(),
        title: `Teamwork: ${teamTask.trim().slice(0, 48)}`,
        body: final,
        folder: "Teamwork",
        createdAtMs: Date.now(),
      },
      ...amarState.library,
    ];
    saveState();
    cb.showToast("Saved to Library");
    rerender();
  });

  // Reminders
  const remTitleEl = document.querySelector<HTMLInputElement>("#amar-reminder-title");
  remTitleEl?.addEventListener("input", () => {
    reminderTitleDraft = remTitleEl.value;
  });
  const remTimeEl = document.querySelector<HTMLInputElement>("#amar-reminder-time");
  remTimeEl?.addEventListener("input", () => {
    reminderTimeDraft = remTimeEl.value || "09:00";
  });
  document.querySelector("[data-amar-reminder-add]")?.addEventListener("click", () => {
    if (!reminderTitleDraft.trim()) {
      cb.showToast("Write the reminder first");
      return;
    }
    amarState.reminders = [
      ...amarState.reminders,
      { id: uid(), title: reminderTitleDraft.trim(), time: reminderTimeDraft, enabled: true, lastFiredDate: "" },
    ].sort((a, b) => a.time.localeCompare(b.time));
    reminderTitleDraft = "";
    saveState();
    cb.showToast("Reminder added");
    rerender();
  });
  document.querySelectorAll<HTMLElement>("[data-amar-reminder-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = amarState.reminders.find((x) => x.id === btn.dataset.amarReminderToggle);
      if (r) r.enabled = !r.enabled;
      saveState();
      rerender();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-reminder-test]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = amarState.reminders.find((x) => x.id === btn.dataset.amarReminderTest);
      if (r) void amarNotify("Munajat AI Hub Reminder", r.title);
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-reminder-delete]").forEach((btn) => {
    btn.addEventListener("click", () => {
      amarState.reminders = amarState.reminders.filter((x) => x.id !== btn.dataset.amarReminderDelete);
      saveState();
      rerender();
    });
  });

  // YouTube
  const ytEl = document.querySelector<HTMLInputElement>("#amar-youtube-input");
  ytEl?.addEventListener("input", () => {
    youtubeInputDraft = ytEl.value;
  });
  document.querySelector("[data-amar-youtube-add]")?.addEventListener("click", async () => {
    const channelId = parseChannelId(youtubeInputDraft);
    if (!channelId) {
      cb.showToast("Paste a channel link with UC… ID (open channel → share → copy link)");
      return;
    }
    if (amarState.youtube.some((c) => c.id === channelId)) {
      cb.showToast("Channel already added");
      return;
    }
    amarState.youtube = [
      ...amarState.youtube,
      { id: channelId, label: channelId, lastSeenVideoId: "", videos: [], checkedAtMs: 0, error: "" },
    ];
    youtubeInputDraft = "";
    saveState();
    youtubeBusy = true;
    rerender();
    await checkAllYoutube(false);
    youtubeBusy = false;
    rerender();
  });
  document.querySelector("[data-amar-youtube-check]")?.addEventListener("click", async () => {
    youtubeBusy = true;
    rerender();
    await checkAllYoutube(true);
    youtubeBusy = false;
    rerender();
  });
  document.querySelectorAll<HTMLElement>("[data-amar-youtube-delete]").forEach((btn) => {
    btn.addEventListener("click", () => {
      amarState.youtube = amarState.youtube.filter((c) => c.id !== btn.dataset.amarYoutubeDelete);
      saveState();
      rerender();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-open-url]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const url = btn.dataset.amarOpenUrl || "";
      if (!url) return;
      try {
        await invoke("open_external_url", { url });
      } catch {
        window.open(url, "_blank");
      }
    });
  });

  // Profile
  const profileField = (id: string, key: "name" | "business" | "audience" | "style") => {
    const el = document.querySelector<HTMLInputElement>(id);
    el?.addEventListener("input", () => {
      amarState.profile[key] = el.value;
    });
  };
  profileField("#amar-profile-name", "name");
  profileField("#amar-profile-business", "business");
  profileField("#amar-profile-audience", "audience");
  profileField("#amar-profile-style", "style");
  document.querySelector("[data-amar-profile-toggle]")?.addEventListener("click", () => {
    amarState.profile.enabled = !amarState.profile.enabled;
    saveState();
    rerender();
  });
  document.querySelector("[data-amar-profile-save]")?.addEventListener("click", () => {
    saveState();
    cb.showToast("Profile saved");
    rerender();
  });

  // Settings: biometric / picture / accent / WhatsApp / license
  document.querySelector("[data-amar-biometric-toggle]")?.addEventListener("click", async () => {
    if (!amarState.biometricEnabled) {
      const status = await amarBiometricStatus();
      const statusEl = document.querySelector("#amar-biometric-status");
      if (statusEl) statusEl.textContent = status;
      if (!status.startsWith("Available")) {
        cb.showToast(status);
        return;
      }
    }
    amarState.biometricEnabled = !amarState.biometricEnabled;
    saveState();
    rerender();
  });
  document.querySelector("[data-amar-biometric-test]")?.addEventListener("click", async () => {
    const ok = await amarBiometricAuthenticate();
    cb.showToast(ok ? "Fingerprint OK" : "Fingerprint not available / cancelled");
  });

  const picEl = document.querySelector<HTMLInputElement>("#amar-home-picture");
  picEl?.addEventListener("change", () => {
    const file = picEl.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        amarState.homePicture = canvas.toDataURL("image/jpeg", 0.82);
        saveState();
        cb.showToast("Home picture set");
        rerender();
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
  document.querySelector("[data-amar-home-picture-remove]")?.addEventListener("click", () => {
    amarState.homePicture = "";
    saveState();
    rerender();
  });
  document.querySelectorAll<HTMLElement>("[data-amar-accent]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyAccent(btn.dataset.amarAccent || "");
      rerender();
    });
  });

  const waEl = document.querySelector<HTMLInputElement>("#amar-whatsapp-number");
  waEl?.addEventListener("input", () => {
    amarState.whatsappNumber = waEl.value;
  });
  document.querySelector("[data-amar-whatsapp-save]")?.addEventListener("click", () => {
    saveState();
    cb.showToast("WhatsApp number saved");
  });
  document.querySelector("[data-amar-whatsapp-open]")?.addEventListener("click", async () => {
    saveState();
    const digits = amarState.whatsappNumber.replace(/\D/g, "");
    if (!digits) {
      cb.showToast("Enter your WhatsApp number first");
      return;
    }
    const url = `https://wa.me/${digits}?text=${encodeURIComponent("Hello, I need help with Munajat AI Hub.")}`;
    try {
      await invoke("open_external_url", { url });
    } catch {
      window.open(url, "_blank");
    }
  });

  const panelEl = document.querySelector<HTMLInputElement>("#amar-license-panel");
  panelEl?.addEventListener("input", () => {
    amarState.license.panelUrl = panelEl.value;
  });
  const codeEl = document.querySelector<HTMLInputElement>("#amar-license-code");
  codeEl?.addEventListener("input", () => {
    amarState.license.code = codeEl.value;
  });
  document.querySelector("[data-amar-license-activate]")?.addEventListener("click", async () => {
    saveState();
    licenseBusy = true;
    rerender();
    const result = await amarLicenseCheck(state.platform);
    licenseBusy = false;
    cb.showToast(
      result === "off"
        ? "No panel configured — license off, app works normally"
        : result === "active"
          ? "License active on this device"
          : result === "unknown"
            ? "Panel unreachable — app stays unlocked"
            : `License ${result}`
    );
    rerender();
  });
}
