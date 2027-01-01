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
  | "dashboard"
  | "skills"
  | "prompts"
  | "library"
  | "link"
  | "workspace"
  | "knowledge"
  | "debate"
  | "quick"
  | "teamwork"
  | "reminders"
  | "youtube"
  | "profile"
  | "settings";

export interface AmarAccountMeta {
  opens: number;
  sends: number;
  lastUsedMs: number;
  note: string;
  tags: string[];
  limitReset: string;
  workspace: string; // workspace id, "" = unassigned
  doneUntilMs: number;
  snoozeUntilMs: number;
}

export interface AmarWorkspace {
  id: string;
  name: string;
  color: string;
}

export interface AmarSessionSet {
  id: string;
  name: string;
  keys: string[]; // "providerId:uuid"
}

export interface AmarKnowledgeItem {
  id: string;
  title: string;
  body: string;
  source: string;
  kind: string; // note | link | transcript | summary | shared | debate | gemini | other
  createdAtMs: number;
}

export interface AmarLinkRule {
  domain: string;
  accountKey: string; // "providerId:uuid"
}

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
  // --- v0.9.16 Tools pack (backward-compatible additions) ---
  lang: "en" | "bn";
  accountMeta: Record<string, AmarAccountMeta>;
  workspaces: AmarWorkspace[];
  activeWorkspace: string; // "all" or a workspace id
  sessionSets: AmarSessionSet[];
  knowledge: AmarKnowledgeItem[];
  linkRules: AmarLinkRule[];
  hibernateMinutes: number; // 0 = off
  redactEnabled: boolean;
  updatedAtMs: number;
}

const STORAGE_KEY = "museprime_amar_v1";
// BYOK Gemini key: device-local ONLY. Never in amar state, sync or export.
const GEMINI_KEY_STORAGE = "munajat_gemini_key_v1";
const GEMINI_MODEL_STORAGE = "munajat_gemini_model_v1";

export const AMAR_DEFAULT_WORKSPACES: AmarWorkspace[] = [
  { id: "stock", name: "Stock", color: "#059669" },
  { id: "ielts", name: "IELTS", color: "#2563eb" },
  { id: "app", name: "App", color: "#7c3aed" },
  { id: "personal", name: "Personal", color: "#d97706" },
];

function defaultAccountMeta(): AmarAccountMeta {
  return {
    opens: 0,
    sends: 0,
    lastUsedMs: 0,
    note: "",
    tags: [],
    limitReset: "",
    workspace: "",
    doneUntilMs: 0,
    snoozeUntilMs: 0,
  };
}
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
  lang: "en",
  accountMeta: {},
  workspaces: structuredClone(AMAR_DEFAULT_WORKSPACES),
  activeWorkspace: "all",
  sessionSets: [],
  knowledge: [],
  linkRules: [],
  hibernateMinutes: 0,
  redactEnabled: true,
  updatedAtMs: 0,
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

/** Fill defaults for any missing/old fields. Used for load, sync and import. */
function normalizeState(parsed: Partial<AmarState> | null | undefined): AmarState {
  const p = parsed ?? {};
  const base = structuredClone(DEFAULT_STATE);
  const accountMeta: Record<string, AmarAccountMeta> = {};
  if (p.accountMeta && typeof p.accountMeta === "object") {
    for (const [key, meta] of Object.entries(p.accountMeta)) {
      if (meta && typeof meta === "object") {
        accountMeta[key] = {
          ...defaultAccountMeta(),
          ...meta,
          tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
        };
      }
    }
  }
  const workspaces =
    Array.isArray(p.workspaces) && p.workspaces.length > 0
      ? p.workspaces
          .filter((w) => w && typeof w.id === "string" && typeof w.name === "string")
          .map((w) => ({ id: w.id, name: w.name, color: /^#[0-9a-fA-F]{6}$/.test(w.color || "") ? w.color : "#2563eb" }))
      : base.workspaces;
  return {
    ...base,
    ...p,
    profile: { ...base.profile, ...(p.profile ?? {}) },
    license: { ...base.license, ...(p.license ?? {}) },
    usage: { ...base.usage, ...(p.usage ?? {}) },
    prompts: Array.isArray(p.prompts) ? p.prompts : [],
    library: Array.isArray(p.library) ? p.library : [],
    reminders: Array.isArray(p.reminders) ? p.reminders : [],
    youtube: Array.isArray(p.youtube) ? p.youtube : [],
    favorites: Array.isArray(p.favorites) ? p.favorites.map(String) : [],
    lang: p.lang === "bn" ? "bn" : "en",
    accountMeta,
    workspaces: workspaces.length > 0 ? workspaces : base.workspaces,
    activeWorkspace: typeof p.activeWorkspace === "string" && p.activeWorkspace ? p.activeWorkspace : "all",
    sessionSets: Array.isArray(p.sessionSets)
      ? p.sessionSets.filter((s) => s && s.id && Array.isArray(s.keys))
      : [],
    knowledge: Array.isArray(p.knowledge)
      ? p.knowledge.filter((k) => k && k.id && typeof k.body === "string")
      : [],
    linkRules: Array.isArray(p.linkRules)
      ? p.linkRules.filter((r) => r && r.domain && r.accountKey)
      : [],
    hibernateMinutes: typeof p.hibernateMinutes === "number" && p.hibernateMinutes > 0 ? p.hibernateMinutes : 0,
    redactEnabled: p.redactEnabled !== false,
    updatedAtMs: typeof p.updatedAtMs === "number" ? p.updatedAtMs : 0,
  };
}

function loadState(): AmarState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    return normalizeState(JSON.parse(raw) as Partial<AmarState>);
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

let syncTimer: number | undefined;

/** State copy safe to sync/export: no Gemini key (never in state anyway),
 *  and the home picture is dropped when it is larger than ~200KB. */
function syncableState(): AmarState {
  const copy = structuredClone(amarState);
  if (copy.homePicture.length > 200 * 1024) copy.homePicture = "";
  return copy;
}

function scheduleToolsSync(): void {
  if (syncTimer !== undefined) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = undefined;
    // Backend command is optional; ignore failures (older build / offline).
    void invoke("amar_sync_state_set", { stateJson: JSON.stringify(syncableState()) }).catch(() => {});
  }, 800);
}

function saveLocalOnly(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(amarState));
  } catch {
    // storage full (e.g. large home picture) — keep in-memory state
  }
}

function saveState(): void {
  amarState.updatedAtMs = Date.now();
  saveLocalOnly();
  scheduleToolsSync();
}

/** Pull Tools state from the backend sync store; newer copy wins.
 *  Local license + biometric settings are always preserved. */
async function pullToolsSync(onChange: () => void): Promise<void> {
  try {
    const raw = await invoke<unknown>("amar_sync_state_get");
    if (!raw) return;
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<AmarState>;
    if (!parsed || typeof parsed !== "object") return;
    const remote = normalizeState(parsed);
    if (remote.updatedAtMs <= amarState.updatedAtMs) return;
    const localLicense = amarState.license;
    const localBiometric = amarState.biometricEnabled;
    const localPicture = amarState.homePicture;
    amarState = remote;
    amarState.license = localLicense;
    amarState.biometricEnabled = localBiometric;
    if (!amarState.homePicture && localPicture) amarState.homePicture = localPicture;
    saveLocalOnly(); // keep remote updatedAtMs; do not echo back to sync
    onChange();
  } catch {
    // sync store unavailable — local state stays authoritative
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
// v0.9.16 exports for hub/main: language, account meta, workspaces, redaction
// ---------------------------------------------------------------------------

export function amarLang(): "en" | "bn" {
  return amarState.lang;
}

/** Pick UI text by the Tools language setting. */
export function amarT(en: string, bn: string): string {
  return amarState.lang === "bn" ? bn : en;
}

export function trackAmarAccountUse(providerId: string, uuid: string, kind: "open" | "send"): void {
  const key = `${providerId}:${uuid}`;
  const meta = amarState.accountMeta[key] ?? defaultAccountMeta();
  if (kind === "open") meta.opens += 1;
  else meta.sends += 1;
  meta.lastUsedMs = Date.now();
  amarState.accountMeta[key] = meta;
  saveState();
}

export function getAmarAccountMeta(providerId: string, uuid: string): AmarAccountMeta {
  const meta = amarState.accountMeta[`${providerId}:${uuid}`];
  return meta ? { ...meta, tags: [...meta.tags] } : defaultAccountMeta();
}

/** Account keys ("providerId:uuid"), most recently used first. */
export function getAmarRecentAccountKeys(limit: number): string[] {
  return Object.entries(amarState.accountMeta)
    .filter(([, m]) => m.lastUsedMs > 0)
    .sort((a, b) => b[1].lastUsedMs - a[1].lastUsedMs)
    .slice(0, Math.max(0, limit))
    .map(([key]) => key);
}

export function getAmarActiveWorkspace(): string {
  return amarState.activeWorkspace;
}

export function getAmarWorkspaces(): AmarWorkspace[] {
  return amarState.workspaces.map((w) => ({ ...w }));
}

export function accountInActiveWorkspace(providerId: string, uuid: string): boolean {
  if (amarState.activeWorkspace === "all") return true;
  return amarState.accountMeta[`${providerId}:${uuid}`]?.workspace === amarState.activeWorkspace;
}

/** True while Done/Snooze is hiding this account. */
export function isAmarAccountHidden(providerId: string, uuid: string): boolean {
  const meta = amarState.accountMeta[`${providerId}:${uuid}`];
  if (!meta) return false;
  const now = Date.now();
  return meta.doneUntilMs > now || meta.snoozeUntilMs > now;
}

export function getAmarHibernateMinutes(): number {
  return amarState.hibernateMinutes;
}

export function isAmarRedactionEnabled(): boolean {
  return amarState.redactEnabled;
}

/** Mask emails, API-key-like tokens, BD phone numbers and labelled IDs. */
export function redactAmarSecrets(text: string): { text: string; count: number } {
  let count = 0;
  let out = String(text ?? "");
  const sub = (re: RegExp, replacement: string | ((m: string, ...g: string[]) => string)) => {
    out = out.replace(re, (...args: unknown[]) => {
      count += 1;
      const m = String(args[0]);
      return typeof replacement === "string"
        ? replacement
        : replacement(m, ...(args.slice(1, -2) as string[]));
    });
  };
  // Emails first (they can contain long tokens).
  sub(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]");
  // Well-known API key shapes.
  sub(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[KEY]");
  sub(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[KEY]");
  sub(/\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{20,}\b/g, "[KEY]");
  sub(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[KEY]");
  sub(/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, "Bearer [KEY]");
  // Labelled member/account/user IDs: keep the label, mask the number.
  sub(
    /\b(member|account|user|customer|contributor|seller)?\s*(id|no\.?|number)\s*[:#-]?\s*\d{6,}\b/gi,
    (m) => m.replace(/\d{6,}/, "[ID]")
  );
  // Bangladesh mobile numbers (+8801…, 8801…, 01…), optional separators.
  sub(/(?:\+?880|0)1[3-9](?:[\s-]?\d){8}\b/g, "[PHONE]");
  // Long hex tokens.
  sub(/\b[0-9a-fA-F]{32,}\b/g, "[KEY]");
  // Long base64/base64url tokens mixing letters and digits.
  sub(/\b(?=[A-Za-z0-9+/=_-]*\d)(?=[A-Za-z0-9+/=_-]*[A-Za-z])[A-Za-z0-9+/=_-]{40,}\b/g, "[KEY]");
  return { text: out, count };
}

/** Fill {{variable}} placeholders (except {{input}}) via window.prompt.
 *  Returns null when the user cancels. */
export function fillAmarPromptVariables(text: string): string | null {
  const vars = Array.from(
    new Set(
      Array.from(text.matchAll(/\{\{\s*([A-Za-z0-9_ -]+?)\s*\}\}/g))
        .map((m) => m[1].trim())
        .filter((v) => v && v.toLowerCase() !== "input")
    )
  );
  let out = text;
  for (const v of vars) {
    const answer = window.prompt(amarT(`Value for {{${v}}}`, `{{${v}}} এর মান দিন`), "");
    if (answer === null) return null;
    out = out.replace(new RegExp(`\\{\\{\\s*${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\}\\}`, "g"), answer);
  }
  return out;
}

function addKnowledge(title: string, body: string, source: string, kind: string): AmarKnowledgeItem {
  const item: AmarKnowledgeItem = {
    id: uid(),
    title: title.trim() || body.trim().slice(0, 60) || "Untitled",
    body,
    source,
    kind,
    createdAtMs: Date.now(),
  };
  amarState.knowledge = [item, ...amarState.knowledge];
  saveState();
  return item;
}

/** Android share-sheet inbox: text shared into the app lands in Knowledge.
 *  Fires a window "amar-shared-inbox" event (detail = text) for main/hub. */
export async function checkAmarSharedInbox(cb?: (text: string) => void): Promise<string> {
  try {
    const raw = await invoke<unknown>("amar_shared_inbox");
    const text =
      typeof raw === "string"
        ? raw.trim()
        : raw && typeof raw === "object" && "text" in raw
          ? String((raw as { text?: unknown }).text ?? "").trim()
          : "";
    if (!text) return "";
    addKnowledge(text.split("\n")[0].slice(0, 60), text, "", "shared");
    window.dispatchEvent(new CustomEvent("amar-shared-inbox", { detail: text }));
    cb?.(text);
    return text;
  } catch {
    return "";
  }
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
// In-app update check (user's GitHub fork releases only; no telemetry)
// ---------------------------------------------------------------------------

interface AmarUpdateResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes: string;
  downloadUrl: string | null;
  sha256: string | null;
  filename: string | null;
  size: number | null;
  releasePageUrl: string;
}

const UPDATE_PREFS_KEY = "munajat_update_v1";
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface AmarUpdatePrefs {
  autoCheck: boolean;
  lastCheckMs: number;
  skipVersion: string;
  lastNotifiedVersion: string;
}

function loadUpdatePrefs(): AmarUpdatePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UPDATE_PREFS_KEY) || "{}") as Partial<AmarUpdatePrefs>;
    return {
      autoCheck: raw.autoCheck !== false,
      lastCheckMs: Number(raw.lastCheckMs) || 0,
      skipVersion: String(raw.skipVersion || ""),
      lastNotifiedVersion: String(raw.lastNotifiedVersion || ""),
    };
  } catch {
    return { autoCheck: true, lastCheckMs: 0, skipVersion: "", lastNotifiedVersion: "" };
  }
}

function saveUpdatePrefs(prefs: AmarUpdatePrefs): void {
  try {
    localStorage.setItem(UPDATE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function isAmarUpdateAutoCheck(): boolean {
  return loadUpdatePrefs().autoCheck;
}

let updateCheckBusy = false;
let updateInstallBusy = false;

function dismissUpdateBanner(): void {
  document.querySelector("#amar-update-banner")?.remove();
}

function showUpdateBanner(res: AmarUpdateResult): void {
  dismissUpdateBanner();
  const notes = (res.releaseNotes || "").trim().slice(0, 600);
  const el = document.createElement("div");
  el.id = "amar-update-banner";
  el.className = "amar-update-banner";
  el.innerHTML = `
    <div class="amar-update-title">${amarT("Update available", "আপডেট এসেছে")}: Munajat AI Hub ${esc(res.latestVersion)}</div>
    <div class="amar-update-sub">${amarT("You have", "আপনার আছে")} ${esc(res.currentVersion)} · ${amarT("accounts and logins stay", "account/login থাকবে")}</div>
    ${notes ? `<pre class="amar-update-notes">${esc(notes)}</pre>` : ""}
    <div class="amar-update-status" id="amar-update-status"></div>
    <div class="amar-row">
      <button class="amar-btn amar-btn-primary" id="amar-update-now" type="button" ${res.downloadUrl ? "" : "disabled"}>${amarT("Update now", "এখনই আপডেট")}</button>
      <button class="amar-btn" id="amar-update-later" type="button">${amarT("Later", "পরে")}</button>
      <button class="amar-btn" id="amar-update-skip" type="button">${amarT("Skip this version", "এই version বাদ")}</button>
    </div>
    <div class="amar-update-sub">${amarT(
      "Android will ask you to confirm install; first time it may ask to allow installs from this app.",
      "Android install confirm চাইবে; প্রথমবার এই app থেকে install allow করতে বলতে পারে।"
    )}</div>`;
  document.body.appendChild(el);
  el.querySelector("#amar-update-later")?.addEventListener("click", dismissUpdateBanner);
  el.querySelector("#amar-update-skip")?.addEventListener("click", () => {
    const prefs = loadUpdatePrefs();
    prefs.skipVersion = res.latestVersion;
    saveUpdatePrefs(prefs);
    dismissUpdateBanner();
  });
  el.querySelector("#amar-update-now")?.addEventListener("click", () => {
    void installAmarUpdate(res);
  });
}

async function installAmarUpdate(res: AmarUpdateResult): Promise<void> {
  if (updateInstallBusy || !res.downloadUrl) return;
  updateInstallBusy = true;
  const statusEl = () => document.querySelector<HTMLElement>("#amar-update-status");
  const setStatus = (text: string) => {
    const n = statusEl();
    if (n) n.textContent = text;
  };
  setStatus(amarT("Downloading update…", "আপডেট ডাউনলোড হচ্ছে…"));
  let unlisten: (() => void) | null = null;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    unlisten = await listen<{ percent: number | null; message: string }>(
      "update-progress",
      ({ payload }) => {
        const pct = typeof payload.percent === "number" ? ` ${payload.percent}%` : "";
        setStatus(`${amarT("Downloading update…", "আপডেট ডাউনলোড হচ্ছে…")}${pct}`);
      }
    );
  } catch {
    // progress events are desktop-only; Android shows its own installer UI
  }
  try {
    const outcome = await invoke<{ status: string; message: string }>(
      "download_and_install_update",
      {
        request: {
          version: res.latestVersion,
          downloadUrl: res.downloadUrl,
          sha256: res.sha256,
          filename: res.filename,
        },
      }
    );
    setStatus(outcome.message || amarT("Update ready.", "আপডেট তৈরি।"));
  } catch (err) {
    setStatus(
      `${amarT("Update failed", "আপডেট হয়নি")}: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    updateInstallBusy = false;
    if (unlisten) unlisten();
  }
}

export async function checkAmarUpdate(
  manual: boolean,
  toast?: (text: string) => void
): Promise<void> {
  if (updateCheckBusy || updateInstallBusy) return;
  const prefs = loadUpdatePrefs();
  if (!manual) {
    if (!prefs.autoCheck) return;
    if (Date.now() - prefs.lastCheckMs < UPDATE_CHECK_INTERVAL_MS) return;
  }
  updateCheckBusy = true;
  try {
    const res = await invoke<AmarUpdateResult>("check_for_updates");
    prefs.lastCheckMs = Date.now();
    if (res.hasUpdate && (manual || res.latestVersion !== prefs.skipVersion)) {
      showUpdateBanner(res);
      if (prefs.lastNotifiedVersion !== res.latestVersion) {
        prefs.lastNotifiedVersion = res.latestVersion;
        void amarNotify(
          `Munajat AI Hub ${res.latestVersion} ${amarT("available", "এসেছে")}`,
          amarT("Open the app and tap Update now.", "App খুলে Update now চাপুন।")
        );
      }
    } else if (manual && toast) {
      toast(
        amarT(
          `You are up to date (${res.currentVersion}).`,
          `আপনি সর্বশেষ version-এ আছেন (${res.currentVersion})।`
        )
      );
    }
    saveUpdatePrefs(prefs);
  } catch (err) {
    // Auto-check stays silent offline; manual check reports the error.
    if (manual && toast) {
      toast(
        `${amarT("Update check failed", "আপডেট যাচাই হয়নি")}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  } finally {
    updateCheckBusy = false;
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
  // Local only: a per-minute sync write would clobber other devices' edits.
  saveLocalOnly();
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
  // Update check: on start (throttled to once/day inside), then hourly
  // re-evaluation so a long-running app still notices within a day.
  window.setTimeout(() => void checkAmarUpdate(false), 8000);
  window.setInterval(() => void checkAmarUpdate(false), 60 * 60 * 1000);
  // Tools sync pull + Android shared-text inbox (both optional commands).
  void pullToolsSync(onChange);
  void checkAmarSharedInbox().then((text) => {
    if (text) onChange();
  });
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

const TAB_LABELS: Array<{ id: AmarTab; label: string; bn: string }> = [
  { id: "dashboard", label: "Dashboard", bn: "ড্যাশবোর্ড" },
  { id: "skills", label: "Skills", bn: "স্কিল" },
  { id: "prompts", label: "My Prompts", bn: "আমার প্রম্পট" },
  { id: "library", label: "Library", bn: "লাইব্রেরি" },
  { id: "link", label: "Link", bn: "লিংক" },
  { id: "workspace", label: "Workspace", bn: "ওয়ার্কস্পেস" },
  { id: "knowledge", label: "Knowledge", bn: "জ্ঞানভাণ্ডার" },
  { id: "debate", label: "Debate", bn: "বিতর্ক" },
  { id: "quick", label: "Quick", bn: "কুইক" },
  { id: "teamwork", label: "Teamwork", bn: "টিমওয়ার্ক" },
  { id: "reminders", label: "Reminders", bn: "রিমাইন্ডার" },
  { id: "youtube", label: "YouTube", bn: "ইউটিউব" },
  { id: "profile", label: "My Profile", bn: "আমার প্রোফাইল" },
  { id: "settings", label: "Settings", bn: "সেটিংস" },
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
      <button class="amar-btn" data-amar-copy-compose="1" type="button">${amarT("Copy (with profile)", "কপি (প্রোফাইলসহ)")}</button>
      <button class="amar-btn" data-amar-clear-compose="1" type="button">${amarT("Clear", "মুছুন")}</button>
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
      <button class="amar-btn amar-btn-primary" data-amar-save-prompt="1" type="button">${amarT("Save prompt", "প্রম্পট সেভ")}</button>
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
      <button class="amar-btn" data-amar-paste-clipboard="1" type="button">${amarT("Paste clipboard", "ক্লিপবোর্ড পেস্ট")}</button>
      <button class="amar-btn amar-btn-primary" data-amar-save-library="1" type="button">${amarT("Save to Library", "লাইব্রেরিতে সেভ")}</button>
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
    <div class="amar-section-title">${amarT("App update", "অ্যাপ আপডেট")}</div>
    <p class="amar-sub">${amarT(
      "Checks your GitHub fork releases once a day. When a new version is out you get a notification and an Update now button; accounts and logins stay.",
      "প্রতিদিন একবার আপনার GitHub fork release যাচাই করে। নতুন version এলে notification ও Update now button পাবেন; account/login থাকবে।"
    )} ${amarT("Current", "বর্তমান")}: v${AMAR_APP_VERSION}</p>
    <div class="amar-row">
      <button class="amar-btn" data-amar-update-check="1" type="button">${amarT("Check for updates", "আপডেট যাচাই করুন")}</button>
      <button class="amar-btn ${isAmarUpdateAutoCheck() ? "is-active" : ""}" data-amar-update-auto="1" type="button">${amarT("Auto-check", "অটো যাচাই")}: ${isAmarUpdateAutoCheck() ? amarT("On", "চালু") : amarT("Off", "বন্ধ")}</button>
    </div>

    <div class="amar-section-title">${amarT("Language / ভাষা", "ভাষা / Language")}</div>
    <div class="amar-row">
      <button class="amar-btn ${amarState.lang === "en" ? "is-active" : ""}" data-amar-lang="en" type="button">English</button>
      <button class="amar-btn ${amarState.lang === "bn" ? "is-active" : ""}" data-amar-lang="bn" type="button">বাংলা</button>
    </div>

    <div class="amar-section-title">${amarT("Secret redaction", "গোপন তথ্য ঢাকা")}</div>
    <p class="amar-sub">${amarT(
      "When on, emails, API keys, phone numbers and member IDs are masked before a prompt is copied or sent from Tools.",
      "চালু থাকলে টুলস থেকে প্রম্পট কপি/পাঠানোর আগে ইমেইল, API key, ফোন নম্বর ও মেম্বার ID ঢেকে দেওয়া হয়।"
    )}</p>
    <div class="amar-row">
      <button class="amar-btn ${amarState.redactEnabled ? "is-active" : ""}" data-amar-redact-toggle="1" type="button">${amarT("Redaction", "রিডাকশন")}: ${amarState.redactEnabled ? amarT("On", "চালু") : amarT("Off", "বন্ধ")}</button>
    </div>

    <div class="amar-section-title">${amarT("Tools data export / import", "টুলস ডেটা এক্সপোর্ট / ইমপোর্ট")}</div>
    <p class="amar-sub">${amarT(
      "Exports prompts, library, knowledge, workspaces and settings as JSON. Your Gemini API key is never included.",
      "প্রম্পট, লাইব্রেরি, জ্ঞানভাণ্ডার, ওয়ার্কস্পেস ও সেটিংস JSON হিসেবে এক্সপোর্ট হয়। Gemini API key কখনোই থাকে না।"
    )}</p>
    <div class="amar-row">
      <button class="amar-btn" data-amar-export="1" type="button">${amarT("Export JSON", "JSON এক্সপোর্ট")}</button>
      <label class="amar-btn">${amarT("Import JSON", "JSON ইমপোর্ট")}<input id="amar-import-file" type="file" accept="application/json,.json" hidden /></label>
    </div>

    <div class="amar-section-title">${amarT("Fingerprint lock (Android)", "ফিঙ্গারপ্রিন্ট লক (Android)")}</div>
    <p class="amar-sub">On Android, unlock with fingerprint instead of typing the PIN. On Windows the PIN lock stays. Set a Privacy PIN first, then turn this on.</p>
    <div class="amar-row">
      <button class="amar-btn ${amarState.biometricEnabled ? "is-active" : ""}" data-amar-biometric-toggle="1" type="button">Fingerprint unlock: ${amarState.biometricEnabled ? "On" : "Off"}</button>
      <button class="amar-btn" data-amar-biometric-test="1" type="button">Test fingerprint</button>
      <span class="amar-sub" id="amar-biometric-status"></span>
    </div>

    <div class="amar-section-title">${amarT("Home picture & color theme", "হোম ছবি ও রঙের থিম")}</div>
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

    <div class="amar-section-title">${amarT("WhatsApp help", "WhatsApp সাহায্য")}</div>
    <div class="amar-row">
      <input id="amar-whatsapp-number" class="amar-input" placeholder="WhatsApp number with country code, e.g. 8801…" value="${esc(amarState.whatsappNumber)}" />
      <button class="amar-btn" data-amar-whatsapp-save="1" type="button">Save</button>
      <button class="amar-btn amar-btn-primary" data-amar-whatsapp-open="1" type="button">Get help on WhatsApp</button>
    </div>

    <div class="amar-section-title">${amarT("License", "লাইসেন্স")}</div>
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
    activeTab === "dashboard"
      ? renderDashboardTab(state)
      : activeTab === "skills"
        ? renderSkillsTab()
        : activeTab === "prompts"
          ? renderPromptsTab()
          : activeTab === "library"
            ? renderLibraryTab()
            : activeTab === "link"
              ? renderLinkTab(state)
              : activeTab === "workspace"
                ? renderWorkspaceTab(state)
                : activeTab === "knowledge"
                  ? renderKnowledgeTab(state)
                  : activeTab === "debate"
                    ? renderDebateTab(state)
                    : activeTab === "quick"
                      ? renderQuickTab()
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
            <div class="amar-title">${amarT("Tools", "টুলস")}</div>
            <div class="amar-sub"><b>${APP_NAME_VERSION}</b></div>
            <div class="amar-sub">${amarT(
              "Dashboard · Skills · Link · Workspace · Knowledge · Debate · Quick",
              "ড্যাশবোর্ড · স্কিল · লিংক · ওয়ার্কস্পেস · জ্ঞানভাণ্ডার · বিতর্ক · কুইক"
            )}</div>
          </div>
          <button class="amar-icon-btn" data-amar-close-btn="1" type="button" aria-label="Close">✕</button>
        </div>
        <div class="amar-tabs" role="tablist">
          ${TAB_LABELS.map(
            (t) =>
              `<button class="amar-tab ${activeTab === t.id ? "active" : ""}" data-amar-tab="${t.id}" type="button" role="tab">${esc(amarT(t.label, t.bn))}</button>`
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
// v0.9.16 Tools tabs: Dashboard / Link / Workspace / Knowledge / Debate / Quick
// ---------------------------------------------------------------------------

// Draft (non-persisted) UI state for the new tabs.
let linkUrlDraft = "";
let linkAccountKey = "";
let linkBusy = false;
let linkStatus = "";
let linkResult = "";
let wsNameDraft = "";
let wsColorDraft = "#0ea5e9";
let sessionNameDraft = "";
let sessionChecked: string[] = [];
let ruleDomainDraft = "";
let ruleAccountKey = "";
let routeUrlDraft = "";
let routeStatus = "";
let knowledgeSearch = "";
let knowledgeTitleDraft = "";
let knowledgeBodyDraft = "";
let knowledgeSourceDraft = "";
let knowledgeKindDraft = "note";
let knowledgeQuestionDraft = "";
let knowledgeAccountKey = "";
let knowledgeSelected: string[] = []; // knowledge ids, or "lib:<id>"
let debateTopicDraft = "";
let debateAnswers: Array<{ source: string; text: string; votes: number }> = [
  { source: "", text: "", votes: 0 },
  { source: "", text: "", votes: 0 },
];
let debateBlind = true;
let debateReviewerKey = "";
let debateResult = "";
let debateBusy = false;
let geminiModelDraft = "";
let geminiPromptDraft = "";
let geminiAnswer = "";
let geminiError = "";
let geminiBusy = false;
let geminiAnswerLang: "bn" | "en" | "same" = "bn";
let banglishDraft = "";
let banglishOutput = "";
let ttsDraft = "";
let ttsRate = 1;
let ttsVoiceUri = "";
let screenshotDataUrl = "";
let screenshotQuestionDraft = "";
let screenshotBusy = false;

function ensureMeta(key: string): AmarAccountMeta {
  if (!amarState.accountMeta[key]) amarState.accountMeta[key] = defaultAccountMeta();
  return amarState.accountMeta[key];
}

function providerName(state: ManagerSnapshot, acc: AccountRecord): string {
  const prov = state.providers.find((p) => p.id === acc.providerId);
  return prov?.shortName || prov?.name || acc.providerId;
}

function resolveAccount(state: ManagerSnapshot, key: string): AccountRecord | undefined {
  return state.accounts.find((a) => accountKey(a) === key) ?? state.accounts[0];
}

function accountSelectHtml(id: string, state: ManagerSnapshot, selectedKey: string): string {
  const selected = resolveAccount(state, selectedKey);
  const selKey = selected ? accountKey(selected) : "";
  return `<select id="${id}" class="amar-input amar-select-wide">
    ${
      state.accounts.length === 0
        ? `<option value="">${amarT("No account yet", "কোনো অ্যাকাউন্ট নেই")}</option>`
        : state.accounts
            .map(
              (acc) =>
                `<option value="${esc(accountKey(acc))}" ${accountKey(acc) === selKey ? "selected" : ""}>${esc(acc.alias)} · ${esc(providerName(state, acc))}</option>`
            )
            .join("")
    }
  </select>`;
}

function fmtWhen(ms: number): string {
  if (!ms) return amarT("never", "কখনো না");
  const d = new Date(ms);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return sameDay ? `${amarT("today", "আজ")} ${time}` : `${d.toISOString().slice(0, 10)} ${time}`;
}

function workspaceOptionsHtml(selected: string): string {
  return `<option value="" ${selected === "" ? "selected" : ""}>${amarT("No workspace", "ওয়ার্কস্পেস নেই")}</option>${amarState.workspaces
    .map((w) => `<option value="${esc(w.id)}" ${selected === w.id ? "selected" : ""}>${esc(w.name)}</option>`)
    .join("")}`;
}

/** Send a prompt to an account: native direct when possible, otherwise
 *  copy + open the account so the user pastes (web accounts cannot be
 *  typed into automatically). Applies {{variables}} and redaction.
 *  Returns the native reply, or null for the copy+open path. */
async function dispatchPrompt(
  state: ManagerSnapshot,
  cb: AmarCallbacks,
  key: string,
  rawPrompt: string,
  opts: { saveReplyTitle?: string; kind?: string; source?: string; skipVariables?: boolean } = {}
): Promise<string | null> {
  const acc = resolveAccount(state, key);
  if (!acc) {
    cb.showToast(amarT("Add an AI account first", "আগে একটি AI অ্যাকাউন্ট যোগ করুন"));
    return null;
  }
  const filled = opts.skipVariables ? rawPrompt : fillAmarPromptVariables(rawPrompt);
  if (filled === null) {
    cb.showToast(amarT("Cancelled", "বাতিল করা হয়েছে"));
    return null;
  }
  let prompt = filled;
  if (amarState.redactEnabled) {
    const redacted = redactAmarSecrets(prompt);
    if (redacted.count > 0) {
      prompt = redacted.text;
      cb.showToast(
        amarT(`${redacted.count} secret(s) masked`, `${redacted.count}টি গোপন তথ্য ঢাকা হয়েছে`)
      );
    }
  }
  trackAmarAccountUse(acc.providerId, acc.uuid, "send");
  if (cb.isNativeAccount(acc)) {
    try {
      const reply = await cb.sendNativeDirectPrompt(acc.providerId, acc.uuid, prompt);
      if (reply.trim()) {
        if (opts.saveReplyTitle) {
          addKnowledge(opts.saveReplyTitle, reply.trim(), opts.source ?? "", opts.kind ?? "summary");
        }
        return reply.trim();
      }
    } catch {
      // fall through to copy + open
    }
  }
  const ok = await copyText(prompt);
  cb.showToast(
    ok
      ? amarT("Prompt copied — paste it into the account and send", "প্রম্পট কপি হয়েছে — অ্যাকাউন্টে পেস্ট করে পাঠান")
      : amarT("Copy failed", "কপি হয়নি")
  );
  closeAmarPanel();
  trackAmarAccountUse(acc.providerId, acc.uuid, "open");
  void cb.openAccount(acc.providerId, acc.uuid);
  cb.rerender();
  return null;
}

// --- Dashboard ---------------------------------------------------------------

function renderDashboardTab(state: ManagerSnapshot): string {
  const now = Date.now();
  const totalOpens = Object.values(amarState.accountMeta).reduce((n, m) => n + m.opens, 0);
  const totalSends = Object.values(amarState.accountMeta).reduce((n, m) => n + m.sends, 0);
  const loggedIn = state.accounts.filter((a) => a.authState === "authenticated").length;
  const hidden = state.accounts.filter((a) => isAmarAccountHidden(a.providerId, a.uuid)).length;
  const recent = getAmarRecentAccountKeys(5)
    .map((key) => state.accounts.find((a) => accountKey(a) === key))
    .filter((a): a is AccountRecord => Boolean(a));
  const activeWs = amarState.workspaces.find((w) => w.id === amarState.activeWorkspace);
  return `
    <p class="amar-sub">${amarT(
      "Every account at a glance: usage, quota, notes, workspace, Done/Snooze.",
      "সব অ্যাকাউন্ট এক নজরে: ব্যবহার, কোটা, নোট, ওয়ার্কস্পেস, Done/Snooze।"
    )}</p>
    <div class="amar-stat-grid">
      <div class="amar-stat"><b>${state.accounts.length}</b><span>${amarT("Accounts", "অ্যাকাউন্ট")}</span></div>
      <div class="amar-stat"><b>${loggedIn}</b><span>${amarT("Logged in", "লগইন আছে")}</span></div>
      <div class="amar-stat"><b>${totalOpens}</b><span>${amarT("Opens", "খোলা হয়েছে")}</span></div>
      <div class="amar-stat"><b>${totalSends}</b><span>${amarT("Sends", "পাঠানো হয়েছে")}</span></div>
      <div class="amar-stat"><b>${hidden}</b><span>${amarT("Done/Snoozed", "Done/Snooze")}</span></div>
      <div class="amar-stat"><b>${esc(activeWs ? activeWs.name : amarT("All", "সব"))}</b><span>${amarT("Workspace", "ওয়ার্কস্পেস")}</span></div>
    </div>
    ${
      recent.length > 0
        ? `<div class="amar-section-title">${amarT("Recently used", "সম্প্রতি ব্যবহৃত")}</div>
           <div class="amar-chip-grid">${recent
             .map(
               (acc) =>
                 `<button class="amar-chip" data-amar-dash-open="${esc(accountKey(acc))}" type="button">${esc(acc.alias)} · ${esc(providerName(state, acc))}</button>`
             )
             .join("")}</div>`
        : ""
    }
    <div class="amar-section-title">${amarT("Accounts", "অ্যাকাউন্টসমূহ")}</div>
    ${
      state.accounts.length === 0
        ? `<div class="amar-empty">${amarT("Add an AI account first.", "আগে একটি AI অ্যাকাউন্ট যোগ করুন।")}</div>`
        : `<div class="amar-dash-grid">${state.accounts
            .map((acc) => {
              const key = accountKey(acc);
              const meta = amarState.accountMeta[key] ?? defaultAccountMeta();
              const isHidden = meta.doneUntilMs > now || meta.snoozeUntilMs > now;
              const pct =
                typeof acc.quotaPercent === "number"
                  ? Math.min(100, Math.max(0, acc.quotaPercent))
                  : null;
              return `
        <div class="amar-dash-card ${isHidden ? "is-hidden-acc" : ""}">
          <div class="amar-dash-head">
            <div class="amar-item-main">
              <div class="amar-item-title">${esc(acc.alias)}</div>
              <div class="amar-item-body">${esc(providerName(state, acc))} · ${
                acc.authState === "authenticated"
                  ? amarT("logged in", "লগইন আছে")
                  : acc.authState === "logged_out"
                    ? amarT("logged out", "লগআউট")
                    : amarT("unknown", "অজানা")
              }${isHidden ? ` · <span class="amar-pill">${meta.doneUntilMs > now ? "Done" : "Snoozed"} → ${esc(fmtWhen(Math.max(meta.doneUntilMs, meta.snoozeUntilMs)))}</span>` : ""}</div>
            </div>
            <button class="amar-btn amar-btn-sm" data-amar-dash-open="${esc(key)}" type="button">${amarT("Open", "খুলুন")}</button>
          </div>
          ${acc.quotaText ? `<div class="amar-item-body">${amarT("Quota", "কোটা")}: ${esc(acc.quotaText)}${pct !== null ? ` (${Math.round(pct)}%)` : ""}</div>` : ""}
          ${pct !== null ? `<div class="amar-quota-bar"><span style="width:${pct}%"></span></div>` : ""}
          <div class="amar-item-body">${amarT("Opens", "খোলা")}: ${meta.opens} · ${amarT("Sends", "পাঠানো")}: ${meta.sends} · ${amarT("Last used", "শেষ ব্যবহার")}: ${esc(fmtWhen(meta.lastUsedMs))}</div>
          <label class="amar-field"><span>${amarT("Note", "নোট")}</span>
            <input class="amar-input" data-amar-meta-note="${esc(key)}" value="${esc(meta.note)}" placeholder="${amarT("e.g. best for Bangla writing", "যেমন: বাংলা লেখায় সেরা")}" /></label>
          <label class="amar-field"><span>${amarT("Tags (comma separated)", "ট্যাগ (কমা দিয়ে)")}</span>
            <input class="amar-input" data-amar-meta-tags="${esc(key)}" value="${esc(meta.tags.join(", "))}" placeholder="stock, bangla" /></label>
          <label class="amar-field"><span>${amarT("Limit reset", "লিমিট রিসেট")}</span>
            <input class="amar-input" data-amar-meta-reset="${esc(key)}" value="${esc(meta.limitReset)}" placeholder="${amarT("e.g. resets 1 Jan / every Monday", "যেমন: ১ জানুয়ারি / প্রতি সোমবার")}" /></label>
          <label class="amar-field"><span>${amarT("Workspace", "ওয়ার্কস্পেস")}</span>
            <select class="amar-input" data-amar-meta-workspace="${esc(key)}">${workspaceOptionsHtml(meta.workspace)}</select></label>
          <div class="amar-row amar-row-wrap">
            <button class="amar-btn amar-btn-sm" data-amar-meta-done="${esc(key)}" type="button">✓ Done (${amarT("till tomorrow", "আগামীকাল পর্যন্ত")})</button>
            <button class="amar-btn amar-btn-sm" data-amar-meta-snooze="${esc(key)}" type="button">💤 Snooze 1h</button>
            ${isHidden ? `<button class="amar-btn amar-btn-sm" data-amar-meta-clear="${esc(key)}" type="button">${amarT("Clear", "মুছুন")}</button>` : ""}
          </div>
        </div>`;
            })
            .join("")}</div>`
    }
  `;
}

// --- Link tab ----------------------------------------------------------------

function isYoutubeUrl(url: string): boolean {
  return /(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/)/i.test(url);
}
function isFacebookUrl(url: string): boolean {
  return /(?:facebook\.com|fb\.watch|fb\.com)/i.test(url);
}

async function amarFetchUrl(url: string): Promise<string> {
  const raw = await invoke<unknown>("amar_fetch_url", { url });
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const field of ["body", "text", "html", "content"]) {
      if (typeof obj[field] === "string") return obj[field] as string;
    }
  }
  return "";
}

/** Extract the captionTracks JSON array from a YouTube watch page. */
function parseCaptionTracks(html: string): Array<{ baseUrl: string; languageCode?: string }> {
  const marker = '"captionTracks":';
  const start = html.indexOf(marker);
  if (start < 0) return [];
  const arrStart = html.indexOf("[", start + marker.length);
  if (arrStart < 0) return [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = arrStart; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(html.slice(arrStart, i + 1)) as Array<{
            baseUrl?: string;
            languageCode?: string;
          }>;
          return parsed
            .filter((t) => typeof t.baseUrl === "string" && t.baseUrl)
            .map((t) => ({ baseUrl: String(t.baseUrl), languageCode: t.languageCode }));
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}

function timedTextToTranscript(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const nodes = Array.from(doc.getElementsByTagName("text"));
  return nodes
    .map((node) => {
      const startSec = Math.floor(parseFloat(node.getAttribute("start") || "0"));
      const mm = String(Math.floor(startSec / 60)).padStart(2, "0");
      const ss = String(startSec % 60).padStart(2, "0");
      const text = (node.textContent || "").replace(/\s+/g, " ").trim();
      return text ? `[${mm}:${ss}] ${text}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

function htmlToText(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,nav,footer,header,aside,noscript,svg,form").forEach((el) => el.remove());
  const title = doc.title?.trim() || "";
  const text = (doc.body?.textContent || "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
  return { title, text };
}

function renderLinkTab(state: ManagerSnapshot): string {
  return `
    <p class="amar-sub">${amarT(
      "Paste a YouTube, webpage or PDF link. The app fetches the text/transcript, then asks the chosen account for a Bangla summary. Facebook video is best-effort only (Facebook usually blocks fetching).",
      "YouTube, ওয়েবপেজ বা PDF লিংক দিন। অ্যাপ টেক্সট/ট্রান্সক্রিপ্ট এনে বেছে নেওয়া অ্যাকাউন্টকে বাংলা সারাংশ করতে বলবে। Facebook ভিডিও best-effort মাত্র (Facebook সাধারণত fetch ব্লক করে)।"
    )}</p>
    <label class="amar-field"><span>${amarT("Link", "লিংক")}</span>
      <input id="amar-link-url" class="amar-input" placeholder="https://…" value="${esc(linkUrlDraft)}" /></label>
    <label class="amar-field"><span>${amarT("Send to account", "যে অ্যাকাউন্টে পাঠাবেন")}</span>
      ${accountSelectHtml("amar-link-account", state, linkAccountKey)}</label>
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn amar-btn-primary" data-amar-link-summary="1" type="button" ${linkBusy ? "disabled" : ""}>${linkBusy ? amarT("Working…", "কাজ হচ্ছে…") : amarT("Fetch & Bangla summary", "এনে বাংলা সারাংশ")}</button>
      <button class="amar-btn" data-amar-link-transcript="1" type="button" ${linkBusy ? "disabled" : ""}>${amarT("Transcript", "ট্রান্সক্রিপ্ট")}</button>
      ${linkResult ? `<button class="amar-btn" data-amar-link-copy="1" type="button">${amarT("Copy result", "ফলাফল কপি")}</button>` : ""}
    </div>
    ${linkStatus ? `<p class="amar-sub">${esc(linkStatus)}</p>` : ""}
    ${linkResult ? `<pre class="amar-result">${esc(linkResult.slice(0, 20000))}</pre>` : ""}
  `;
}

// --- Workspace tab -----------------------------------------------------------

function renderWorkspaceTab(state: ManagerSnapshot): string {
  const countFor = (id: string) =>
    state.accounts.filter((a) => amarState.accountMeta[accountKey(a)]?.workspace === id).length;
  return `
    <p class="amar-sub">${amarT(
      "Workspaces group accounts by job. The active workspace filters the Home account list (hub applies it).",
      "ওয়ার্কস্পেস কাজ অনুযায়ী অ্যাকাউন্ট ভাগ করে। সক্রিয় ওয়ার্কস্পেস Home-এর তালিকা ফিল্টার করে।"
    )}</p>
    <div class="amar-chip-grid">
      <button class="amar-chip ${amarState.activeWorkspace === "all" ? "is-selected" : ""}" data-amar-ws-active="all" type="button">${amarT("All accounts", "সব অ্যাকাউন্ট")}</button>
      ${amarState.workspaces
        .map(
          (w) =>
            `<button class="amar-chip ${amarState.activeWorkspace === w.id ? "is-selected" : ""}" data-amar-ws-active="${esc(w.id)}" type="button"><span class="amar-dot" style="background:${esc(w.color)}"></span>${esc(w.name)} (${countFor(w.id)})</button>`
        )
        .join("")}
    </div>
    <div class="amar-row">
      <input id="amar-ws-name" class="amar-input" placeholder="${amarT("New workspace name", "নতুন ওয়ার্কস্পেসের নাম")}" value="${esc(wsNameDraft)}" />
      <input id="amar-ws-color" class="amar-color" type="color" value="${esc(wsColorDraft)}" />
      <button class="amar-btn amar-btn-primary" data-amar-ws-add="1" type="button">${amarT("Add workspace", "ওয়ার্কস্পেস যোগ")}</button>
    </div>
    <div class="amar-list">
      ${amarState.workspaces
        .map(
          (w) => `<div class="amar-item"><div class="amar-item-main">
            <div class="amar-item-title"><span class="amar-dot" style="background:${esc(w.color)}"></span>${esc(w.name)}</div>
            <div class="amar-item-body">${countFor(w.id)} ${amarT("account(s)", "অ্যাকাউন্ট")}${amarState.activeWorkspace === w.id ? ` · ${amarT("active", "সক্রিয়")}` : ""}</div>
          </div><div class="amar-item-actions">
            <button class="amar-btn amar-btn-sm" data-amar-ws-active="${esc(w.id)}" type="button">${amarT("Set active", "সক্রিয় করুন")}</button>
            <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-ws-delete="${esc(w.id)}" type="button">${amarT("Delete", "মুছুন")}</button>
          </div></div>`
        )
        .join("")}
    </div>

    <div class="amar-section-title">${amarT("Assign accounts", "অ্যাকাউন্ট বসান")}</div>
    ${
      state.accounts.length === 0
        ? `<div class="amar-empty">${amarT("Add an AI account first.", "আগে একটি AI অ্যাকাউন্ট যোগ করুন।")}</div>`
        : `<div class="amar-list">${state.accounts
            .map((acc) => {
              const key = accountKey(acc);
              const meta = amarState.accountMeta[key] ?? defaultAccountMeta();
              return `<div class="amar-item"><div class="amar-item-main">
                <div class="amar-item-title">${esc(acc.alias)} · ${esc(providerName(state, acc))}</div>
              </div>
              <select class="amar-input amar-select-wide" data-amar-meta-workspace="${esc(key)}">${workspaceOptionsHtml(meta.workspace)}</select>
              </div>`;
            })
            .join("")}</div>`
    }

    <div class="amar-section-title">${amarT("Session Sets", "সেশন সেট")}</div>
    <p class="amar-sub">${amarT(
      "Tick accounts, name the set, save. One tap opens the first account (list copied) or opens them one by one.",
      "অ্যাকাউন্ট টিক দিয়ে নাম দিয়ে সেভ করুন। এক ট্যাপে প্রথমটি খুলবে (তালিকা কপি হবে) অথবা একে একে সব খুলবে।"
    )}</p>
    <div class="amar-chip-grid">
      ${state.accounts
        .map((acc) => {
          const key = accountKey(acc);
          const on = sessionChecked.includes(key);
          return `<button class="amar-chip ${on ? "is-selected" : ""}" data-amar-session-check="${esc(key)}" type="button">${on ? "✓ " : ""}${esc(acc.alias)} · ${esc(providerName(state, acc))}</button>`;
        })
        .join("") || `<div class="amar-empty">${amarT("Add an AI account first.", "আগে একটি AI অ্যাকাউন্ট যোগ করুন।")}</div>`}
    </div>
    <div class="amar-row">
      <input id="amar-session-name" class="amar-input" placeholder="${amarT("Set name, e.g. Morning stock", "সেটের নাম, যেমন: সকালের স্টক")}" value="${esc(sessionNameDraft)}" />
      <button class="amar-btn amar-btn-primary" data-amar-session-create="1" type="button">${amarT("Create set", "সেট তৈরি")}</button>
    </div>
    <div class="amar-list">
      ${
        amarState.sessionSets.length === 0
          ? `<div class="amar-empty">${amarT("No session sets yet.", "এখনো কোনো সেশন সেট নেই।")}</div>`
          : amarState.sessionSets
              .map((set) => {
                const names = set.keys
                  .map((k) => state.accounts.find((a) => accountKey(a) === k)?.alias ?? k)
                  .join(", ");
                return `<div class="amar-item"><div class="amar-item-main">
                  <div class="amar-item-title">${esc(set.name)}</div>
                  <div class="amar-item-body">${esc(names)}</div>
                </div><div class="amar-item-actions">
                  <button class="amar-btn amar-btn-sm amar-btn-primary" data-amar-session-open-first="${esc(set.id)}" type="button">${amarT("Open first", "প্রথমটি খুলুন")}</button>
                  <button class="amar-btn amar-btn-sm" data-amar-session-open-all="${esc(set.id)}" type="button">${amarT("Open one by one", "একে একে খুলুন")}</button>
                  <button class="amar-btn amar-btn-sm" data-amar-session-copy="${esc(set.id)}" type="button">${amarT("Copy list", "তালিকা কপি")}</button>
                  <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-session-delete="${esc(set.id)}" type="button">${amarT("Delete", "মুছুন")}</button>
                </div></div>`;
              })
              .join("")
      }
    </div>

    <div class="amar-section-title">${amarT("Link routing", "লিংক রাউটিং")}</div>
    <p class="amar-sub">${amarT(
      "Links from a domain open with its account (e.g. youtube.com → your Gemini account).",
      "কোনো ডোমেইনের লিংক তার অ্যাকাউন্টে খুলবে (যেমন youtube.com → আপনার Gemini অ্যাকাউন্ট)।"
    )}</p>
    <div class="amar-row">
      <input id="amar-rule-domain" class="amar-input" placeholder="youtube.com" value="${esc(ruleDomainDraft)}" />
      ${accountSelectHtml("amar-rule-account", state, ruleAccountKey)}
      <button class="amar-btn amar-btn-primary" data-amar-rule-add="1" type="button">${amarT("Add rule", "রুল যোগ")}</button>
    </div>
    <div class="amar-list">
      ${
        amarState.linkRules.length === 0
          ? `<div class="amar-empty">${amarT("No routing rules yet.", "এখনো কোনো রাউটিং রুল নেই।")}</div>`
          : amarState.linkRules
              .map((rule, i) => {
                const acc = state.accounts.find((a) => accountKey(a) === rule.accountKey);
                return `<div class="amar-item"><div class="amar-item-main">
                  <div class="amar-item-title">${esc(rule.domain)} → ${esc(acc ? `${acc.alias} · ${providerName(state, acc)}` : rule.accountKey)}</div>
                </div><div class="amar-item-actions">
                  <button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-rule-delete="${i}" type="button">${amarT("Delete", "মুছুন")}</button>
                </div></div>`;
              })
              .join("")
      }
    </div>
    <div class="amar-row">
      <input id="amar-route-url" class="amar-input" placeholder="${amarT("Test: paste a link", "পরীক্ষা: লিংক দিন")}" value="${esc(routeUrlDraft)}" />
      <button class="amar-btn" data-amar-route-open="1" type="button">${amarT("Open routed link", "রাউট করে খুলুন")}</button>
    </div>
    ${routeStatus ? `<p class="amar-sub">${esc(routeStatus)}</p>` : ""}

    <div class="amar-section-title">${amarT("Hibernation", "হাইবারনেশন")}</div>
    <p class="amar-sub">${amarT(
      "Idle web accounts can be put to sleep to save memory; they wake when opened. The hub applies this setting.",
      "অলস ওয়েব অ্যাকাউন্ট ঘুম পাড়িয়ে মেমরি বাঁচানো যায়; খুললেই জাগবে। হাব এই সেটিং প্রয়োগ করে।"
    )}</p>
    <div class="amar-row">
      <select id="amar-hibernate" class="amar-input amar-select-wide">
        ${[0, 5, 10, 15, 30, 60]
          .map(
            (m) =>
              `<option value="${m}" ${amarState.hibernateMinutes === m ? "selected" : ""}>${m === 0 ? amarT("Off", "বন্ধ") : `${m} ${amarT("minutes", "মিনিট")}`}</option>`
          )
          .join("")}
      </select>
    </div>
  `;
}

// --- Knowledge tab -----------------------------------------------------------

function knowledgeBundleText(state: ManagerSnapshot, ids: string[]): string {
  const parts: string[] = [];
  for (const id of ids) {
    if (id.startsWith("lib:")) {
      const item = amarState.library.find((i) => i.id === id.slice(4));
      if (item) parts.push(`## ${item.title}\n${item.body}`);
    } else {
      const item = amarState.knowledge.find((i) => i.id === id);
      if (item) parts.push(`## ${item.title}${item.source ? `\nSource: ${item.source}` : ""}\n${item.body}`);
    }
  }
  void state;
  return parts.join("\n\n---\n\n");
}

function renderKnowledgeTab(state: ManagerSnapshot): string {
  const q = knowledgeSearch.trim().toLowerCase();
  const match = (title: string, body: string, extra: string) =>
    !q || `${title} ${body} ${extra}`.toLowerCase().includes(q);
  const knowledge = amarState.knowledge.filter((k) => match(k.title, k.body, `${k.kind} ${k.source}`));
  const library = amarState.library.filter((i) => match(i.title, i.body, i.folder));
  const itemRow = (id: string, title: string, body: string, meta: string, deletable: boolean) => `
    <div class="amar-item">
      <label class="amar-check"><input type="checkbox" data-amar-knowledge-check="${esc(id)}" ${knowledgeSelected.includes(id) ? "checked" : ""} /></label>
      <div class="amar-item-main">
        <div class="amar-item-title">${esc(title)} <span class="amar-pill">${esc(meta)}</span></div>
        <div class="amar-item-body">${esc(body.slice(0, 220))}</div>
      </div>
      <div class="amar-item-actions">
        <button class="amar-btn amar-btn-sm" data-amar-knowledge-copy="${esc(id)}" type="button">${amarT("Copy", "কপি")}</button>
        <button class="amar-btn amar-btn-sm" data-amar-knowledge-send="${esc(id)}" type="button">${amarT("Send", "পাঠান")}</button>
        ${deletable ? `<button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-knowledge-delete="${esc(id)}" type="button">${amarT("Delete", "মুছুন")}</button>` : ""}
      </div>
    </div>`;
  return `
    <p class="amar-sub">${amarT(
      "Your saved notes, links, transcripts and summaries (Library items included). Tick items to build a context bundle for a prompt.",
      "আপনার সেভ করা নোট, লিংক, ট্রান্সক্রিপ্ট ও সারাংশ (লাইব্রেরিসহ)। টিক দিয়ে প্রম্পটের জন্য কনটেক্সট বান্ডল বানান।"
    )}</p>
    <div class="amar-row">
      <input id="amar-knowledge-search" class="amar-input" placeholder="${amarT("Search knowledge…", "জ্ঞানভাণ্ডারে খুঁজুন…")}" value="${esc(knowledgeSearch)}" />
      <button class="amar-btn" data-amar-goto-library="1" type="button">${amarT("Library tab", "লাইব্রেরি ট্যাব")}</button>
    </div>
    <label class="amar-field"><span>${amarT("Add note / link — title", "নোট / লিংক যোগ — শিরোনাম")}</span>
      <input id="amar-knowledge-title" class="amar-input" value="${esc(knowledgeTitleDraft)}" placeholder="${amarT("Title", "শিরোনাম")}" /></label>
    <textarea id="amar-knowledge-body" class="amar-textarea" rows="3" placeholder="${amarT("Note text…", "নোটের লেখা…")}">${esc(knowledgeBodyDraft)}</textarea>
    <div class="amar-row">
      <input id="amar-knowledge-source" class="amar-input" placeholder="${amarT("Source link (optional)", "সোর্স লিংক (ঐচ্ছিক)")}" value="${esc(knowledgeSourceDraft)}" />
      <select id="amar-knowledge-kind" class="amar-input amar-select">
        ${["note", "link", "transcript", "summary", "other"]
          .map((k) => `<option value="${k}" ${knowledgeKindDraft === k ? "selected" : ""}>${k}</option>`)
          .join("")}
      </select>
      <button class="amar-btn amar-btn-primary" data-amar-knowledge-add="1" type="button">${amarT("Save", "সেভ")}</button>
    </div>
    <div class="amar-section-title">${amarT("Use selected as context", "বেছে নেওয়াগুলো কনটেক্সট হিসেবে")}</div>
    <label class="amar-field"><span>${amarT("Question / instruction", "প্রশ্ন / নির্দেশ")}</span>
      <input id="amar-knowledge-question" class="amar-input" value="${esc(knowledgeQuestionDraft)}" placeholder="${amarT("e.g. Summarize this in Bangla", "যেমন: এটি বাংলায় সারাংশ করো")}" /></label>
    <div class="amar-row">
      ${accountSelectHtml("amar-knowledge-account", state, knowledgeAccountKey)}
      <button class="amar-btn" data-amar-knowledge-bundle-copy="1" type="button">${amarT("Copy bundle", "বান্ডল কপি")} (${knowledgeSelected.length})</button>
      <button class="amar-btn amar-btn-primary" data-amar-knowledge-bundle-send="1" type="button">${amarT("Send bundle", "বান্ডল পাঠান")}</button>
    </div>
    <div class="amar-list">
      ${knowledge.map((k) => itemRow(k.id, k.title, k.body, k.kind, true)).join("")}
      ${library.map((i) => itemRow(`lib:${i.id}`, i.title, i.body, `library${i.folder ? ` · ${i.folder}` : ""}`, false)).join("")}
      ${knowledge.length + library.length === 0 ? `<div class="amar-empty">${amarT("Nothing here yet — add a note above or use the Link tab.", "এখনো কিছু নেই — উপরে নোট যোগ করুন বা লিংক ট্যাব ব্যবহার করুন।")}</div>` : ""}
    </div>
  `;
}

// --- Debate tab --------------------------------------------------------------

function debateLabel(i: number): string {
  return String.fromCharCode(65 + i); // A, B, C…
}

function renderDebateTab(state: ManagerSnapshot): string {
  return `
    <p class="amar-sub">${amarT(
      "Collect answers from different AIs, hide who wrote what (blind), vote, then let a reviewer account critique and merge the best answer.",
      "বিভিন্ন AI-এর উত্তর জমা করুন, কে লিখেছে লুকান (ব্লাইন্ড), ভোট দিন, তারপর রিভিউয়ার অ্যাকাউন্ট দিয়ে যাচাই ও সেরা উত্তর বানান।"
    )}</p>
    <label class="amar-field"><span>${amarT("Question / topic", "প্রশ্ন / বিষয়")}</span>
      <textarea id="amar-debate-topic" class="amar-textarea" rows="2" placeholder="${amarT("What was asked?", "কী জিজ্ঞেস করা হয়েছিল?")}">${esc(debateTopicDraft)}</textarea></label>
    <div class="amar-row">
      <button class="amar-btn ${debateBlind ? "is-active" : ""}" data-amar-debate-blind="1" type="button">${amarT("Blind labels", "ব্লাইন্ড লেবেল")}: ${debateBlind ? amarT("On", "চালু") : amarT("Off", "বন্ধ")}</button>
      <button class="amar-btn" data-amar-debate-add="1" type="button">+ ${amarT("Add answer", "উত্তর যোগ")}</button>
    </div>
    ${debateAnswers
      .map(
        (ans, i) => `
    <div class="amar-dash-card">
      <div class="amar-dash-head">
        <div class="amar-item-title">${amarT("Answer", "উত্তর")} ${debateLabel(i)}${!debateBlind && ans.source ? ` · ${esc(ans.source)}` : ""} <span class="amar-pill">🗳 ${ans.votes}</span></div>
        <div class="amar-item-actions">
          <button class="amar-btn amar-btn-sm" data-amar-debate-vote="${i}" type="button">${amarT("Vote", "ভোট")}</button>
          <button class="amar-btn amar-btn-sm" data-amar-debate-winner="${i}" type="button">🏆 ${amarT("Winner", "বিজয়ী")}</button>
          ${debateAnswers.length > 2 ? `<button class="amar-btn amar-btn-sm amar-btn-danger" data-amar-debate-remove="${i}" type="button">✕</button>` : ""}
        </div>
      </div>
      ${debateBlind ? "" : `<input class="amar-input" data-amar-debate-source="${i}" value="${esc(ans.source)}" placeholder="${amarT("Source account (hidden in blind mode)", "সোর্স অ্যাকাউন্ট (ব্লাইন্ড মোডে লুকানো)")}" />`}
      <textarea class="amar-textarea" rows="4" data-amar-debate-text="${i}" placeholder="${amarT("Paste this AI's answer…", "এই AI-এর উত্তর পেস্ট করুন…")}">${esc(ans.text)}</textarea>
    </div>`
      )
      .join("")}
    <div class="amar-section-title">${amarT("Shadow reviewer", "শ্যাডো রিভিউয়ার")}</div>
    <div class="amar-row">
      ${accountSelectHtml("amar-debate-reviewer", state, debateReviewerKey)}
      <button class="amar-btn amar-btn-primary" data-amar-debate-review="1" type="button" ${debateBusy ? "disabled" : ""}>${debateBusy ? amarT("Working…", "কাজ হচ্ছে…") : amarT("Critique & merge", "যাচাই ও মার্জ")}</button>
    </div>
    ${debateResult ? `<pre class="amar-result">${esc(debateResult.slice(0, 20000))}</pre>
    <div class="amar-row"><button class="amar-btn" data-amar-debate-copy-result="1" type="button">${amarT("Copy reviewer result", "রিভিউয়ারের ফলাফল কপি")}</button></div>` : ""}
  `;
}

// --- Quick tab ---------------------------------------------------------------

function geminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

function banglaVoices(): SpeechSynthesisVoice[] {
  try {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    return [...voices].sort((a, b) => {
      const ab = a.lang.toLowerCase().startsWith("bn") ? 0 : 1;
      const bb = b.lang.toLowerCase().startsWith("bn") ? 0 : 1;
      return ab - bb || a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}

function renderQuickTab(): string {
  const hasKey = Boolean(geminiKey());
  const model = geminiModelDraft || (() => {
    try {
      return localStorage.getItem(GEMINI_MODEL_STORAGE) || "gemini-2.0-flash";
    } catch {
      return "gemini-2.0-flash";
    }
  })();
  const redactPreview = redactAmarSecrets(`${geminiPromptDraft}\n${banglishDraft}`).count;
  const voices = banglaVoices();
  return `
    <div class="amar-section-title">${amarT("Quick ask — your own Gemini key (BYOK)", "কুইক জিজ্ঞাসা — নিজের Gemini key (BYOK)")}</div>
    <p class="amar-sub">${amarT(
      "Free-tier Gemini with your own key, without opening an account. The key stays on this device only — never synced, never exported.",
      "অ্যাকাউন্ট না খুলেই নিজের key দিয়ে ফ্রি Gemini। Key শুধু এই ডিভাইসেই থাকে — সিঙ্ক বা এক্সপোর্ট হয় না।"
    )}</p>
    <div class="amar-row">
      <input id="amar-gemini-key" class="amar-input" type="password" autocomplete="off" placeholder="${hasKey ? amarT("Key saved on this device (paste to replace)", "Key এই ডিভাইসে সেভ আছে (বদলাতে পেস্ট করুন)") : "AIza… (Gemini API key)"}" />
      <button class="amar-btn" data-amar-gemini-key-save="1" type="button">${amarT("Save key", "Key সেভ")}</button>
      ${hasKey ? `<button class="amar-btn amar-btn-danger" data-amar-gemini-key-clear="1" type="button">${amarT("Clear key", "Key মুছুন")}</button>` : ""}
    </div>
    <div class="amar-row">
      <input id="amar-gemini-model" class="amar-input" value="${esc(model)}" placeholder="gemini-2.0-flash" />
      <select id="amar-gemini-lang" class="amar-input amar-select">
        <option value="bn" ${geminiAnswerLang === "bn" ? "selected" : ""}>${amarT("Answer in Bangla", "বাংলায় উত্তর")}</option>
        <option value="en" ${geminiAnswerLang === "en" ? "selected" : ""}>${amarT("Answer in English", "ইংরেজিতে উত্তর")}</option>
        <option value="same" ${geminiAnswerLang === "same" ? "selected" : ""}>${amarT("Same language", "একই ভাষায়")}</option>
      </select>
    </div>
    <textarea id="amar-gemini-prompt" class="amar-textarea" rows="3" placeholder="${amarT("Ask anything…", "যা খুশি জিজ্ঞেস করুন…")}">${esc(geminiPromptDraft)}</textarea>
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn amar-btn-primary" data-amar-gemini-ask="1" type="button" ${geminiBusy ? "disabled" : ""}>${geminiBusy ? amarT("Asking…", "জিজ্ঞেস হচ্ছে…") : amarT("Ask Gemini", "Gemini-কে জিজ্ঞেস")}</button>
      <span class="amar-sub">${amarT("Redaction", "রিডাকশন")}: ${amarState.redactEnabled ? amarT("on", "চালু") : amarT("off", "বন্ধ")} · ${redactPreview} ${amarT("secret(s) in the text above", "টি গোপন তথ্য উপরের লেখায়")}</span>
    </div>
    ${geminiError ? `<div class="amar-error">${esc(geminiError)}</div>` : ""}
    ${geminiAnswer ? `<pre class="amar-result">${esc(geminiAnswer)}</pre>
    <div class="amar-row">
      <button class="amar-btn" data-amar-gemini-copy="1" type="button">${amarT("Copy answer", "উত্তর কপি")}</button>
      <button class="amar-btn" data-amar-gemini-save="1" type="button">${amarT("Save to Knowledge", "জ্ঞানভাণ্ডারে সেভ")}</button>
      <button class="amar-btn" data-amar-gemini-to-tts="1" type="button">${amarT("Listen (TTS)", "শুনুন (TTS)")}</button>
    </div>` : ""}

    <div class="amar-section-title">${amarT("Banglish cleaner", "বাংলিশ ক্লিনার")}</div>
    <p class="amar-sub">${amarT(
      "Local cleanup fixes spacing, punctuation and capitals. Gemini rewrite turns Banglish into clean Bangla or English.",
      "লোকাল ক্লিনআপ স্পেস, যতিচিহ্ন ও বড় হাতের অক্ষর ঠিক করে। Gemini রিরাইট বাংলিশকে পরিষ্কার বাংলা বা ইংরেজি করে।"
    )}</p>
    <textarea id="amar-banglish" class="amar-textarea" rows="3" placeholder="ami kalke stock e notun design upload korbo…">${esc(banglishDraft)}</textarea>
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn" data-amar-banglish-clean="1" type="button">${amarT("Clean locally", "লোকালি পরিষ্কার")}</button>
      <button class="amar-btn" data-amar-banglish-gemini-bn="1" type="button" ${geminiBusy ? "disabled" : ""}>Gemini → বাংলা</button>
      <button class="amar-btn" data-amar-banglish-gemini-en="1" type="button" ${geminiBusy ? "disabled" : ""}>Gemini → English</button>
      ${banglishOutput ? `<button class="amar-btn" data-amar-banglish-copy="1" type="button">${amarT("Copy cleaned", "পরিষ্কার লেখা কপি")}</button>
      <button class="amar-btn" data-amar-banglish-to-prompt="1" type="button">${amarT("Use as prompt", "প্রম্পট হিসেবে")}</button>` : ""}
    </div>
    ${banglishOutput ? `<pre class="amar-result">${esc(banglishOutput)}</pre>` : ""}

    <div class="amar-section-title">${amarT("Listen — text to speech", "শুনুন — টেক্সট টু স্পিচ")}</div>
    <textarea id="amar-tts-text" class="amar-textarea" rows="3" placeholder="${amarT("Paste an answer to hear it…", "শুনতে উত্তর পেস্ট করুন…")}">${esc(ttsDraft)}</textarea>
    <div class="amar-row amar-row-wrap">
      <select id="amar-tts-voice" class="amar-input amar-select-wide">
        ${voices.length === 0 ? `<option value="">${amarT("Default voice", "ডিফল্ট ভয়েস")}</option>` : voices.map((v) => `<option value="${esc(v.voiceURI)}" ${ttsVoiceUri === v.voiceURI ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("")}
      </select>
      <label class="amar-sub">${amarT("Speed", "গতি")} <input id="amar-tts-rate" type="range" min="0.5" max="1.5" step="0.1" value="${ttsRate}" /></label>
      <button class="amar-btn amar-btn-primary" data-amar-tts-speak="1" type="button">▶ ${amarT("Speak", "বলুন")}</button>
      <button class="amar-btn" data-amar-tts-stop="1" type="button">⏹ ${amarT("Stop", "থামুন")}</button>
    </div>

    <div class="amar-section-title">${amarT("Screenshot ask", "স্ক্রিনশট জিজ্ঞাসা")}</div>
    <p class="amar-sub">${amarT(
      "Take or paste a screenshot, write your question, then copy both. Honest note: web AI accounts cannot receive the image automatically — paste the image into the account yourself (Ctrl+V), then paste the question.",
      "স্ক্রিনশট নিন বা পেস্ট করুন, প্রশ্ন লিখুন, তারপর দুটোই কপি করুন। সত্যি কথা: ওয়েব AI অ্যাকাউন্টে ছবি অটোমেটিক যায় না — ছবিটি নিজে অ্যাকাউন্টে পেস্ট করুন (Ctrl+V), তারপর প্রশ্নটি পেস্ট করুন।"
    )}</p>
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn" data-amar-screenshot="1" type="button" ${screenshotBusy ? "disabled" : ""}>${screenshotBusy ? amarT("Capturing…", "নেওয়া হচ্ছে…") : "📷 " + amarT("Take screenshot", "স্ক্রিনশট নিন")}</button>
      <button class="amar-btn" data-amar-screenshot-clipboard="1" type="button">${amarT("Paste image from clipboard", "ক্লিপবোর্ড থেকে ছবি")}</button>
      <label class="amar-btn">${amarT("Choose image", "ছবি বেছে নিন")}<input id="amar-screenshot-file" type="file" accept="image/*" hidden /></label>
    </div>
    ${screenshotDataUrl ? `<img class="amar-shot-preview" src="${screenshotDataUrl}" alt="Screenshot" />` : ""}
    <input id="amar-screenshot-question" class="amar-input" placeholder="${amarT("Your question about this screenshot…", "স্ক্রিনশট নিয়ে আপনার প্রশ্ন…")}" value="${esc(screenshotQuestionDraft)}" />
    <div class="amar-row amar-row-wrap">
      <button class="amar-btn amar-btn-primary" data-amar-screenshot-copy="1" type="button">${amarT("Copy image + question", "ছবি + প্রশ্ন কপি")}</button>
      ${screenshotDataUrl ? `<button class="amar-btn" data-amar-screenshot-download="1" type="button">${amarT("Download image", "ছবি ডাউনলোড")}</button>` : ""}
    </div>
  `;
}

// --- Bindings for the v0.9.16 tabs -------------------------------------------

function draftInput(id: string, set: (v: string) => void): void {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id);
  el?.addEventListener("input", () => set(el.value));
  el?.addEventListener("change", () => set(el.value));
}

async function runLink(state: ManagerSnapshot, cb: AmarCallbacks, mode: "summary" | "transcript"): Promise<void> {
  const url = linkUrlDraft.trim();
  if (!/^https?:\/\//i.test(url)) {
    cb.showToast(amarT("Paste a full https:// link first", "আগে পুরো https:// লিংক দিন"));
    return;
  }
  if (!resolveAccount(state, linkAccountKey)) {
    cb.showToast(amarT("Add an AI account first", "আগে একটি AI অ্যাকাউন্ট যোগ করুন"));
    return;
  }
  linkBusy = true;
  linkStatus = amarT("Fetching…", "আনা হচ্ছে…");
  linkResult = "";
  cb.rerender();

  const fallbackPrompt = (why: string) =>
    `Please open this link and ${mode === "transcript" ? "write its full transcript/text" : "summarize it in Bangla (বাংলায় সারাংশ) with key points"}:\n${url}\n\n(${why} If you cannot open links, say so clearly.)`;

  let prompt = "";
  let saveTitle = "";
  try {
    if (isFacebookUrl(url)) {
      // Best-effort only: Facebook normally blocks server-side fetching.
      linkStatus = amarT(
        "Facebook video (best-effort): fetching is usually blocked, so the account is asked to open the link.",
        "Facebook ভিডিও (best-effort): fetch সাধারণত ব্লক হয়, তাই অ্যাকাউন্টকে লিংক খুলতে বলা হচ্ছে।"
      );
      prompt = fallbackPrompt("Facebook link — best effort.");
      saveTitle = `Facebook link: ${url.slice(0, 60)}`;
    } else if (isYoutubeUrl(url)) {
      const html = await amarFetchUrl(url);
      const tracks = parseCaptionTracks(html);
      const track =
        tracks.find((t) => t.languageCode?.toLowerCase().startsWith("bn")) ??
        tracks.find((t) => t.languageCode?.toLowerCase().startsWith("en")) ??
        tracks[0];
      if (!track) {
        linkStatus = amarT(
          "No captions found for this video — asking the account to open the link instead.",
          "এই ভিডিওতে ক্যাপশন পাওয়া যায়নি — অ্যাকাউন্টকে লিংক খুলতে বলা হচ্ছে।"
        );
        prompt = fallbackPrompt("YouTube video without captions.");
        saveTitle = `YouTube (no captions): ${url.slice(0, 60)}`;
      } else {
        const xml = await amarFetchUrl(track.baseUrl.replace(/\\u0026/g, "&"));
        const transcript = timedTextToTranscript(xml);
        if (!transcript) throw new Error(amarT("Caption track was empty", "ক্যাপশন খালি ছিল"));
        linkResult = transcript;
        addKnowledge(`Transcript: ${url.slice(0, 60)}`, transcript, url, "transcript");
        linkStatus = amarT("Transcript saved to Knowledge.", "ট্রান্সক্রিপ্ট জ্ঞানভাণ্ডারে সেভ হয়েছে।");
        prompt =
          mode === "transcript"
            ? `Clean up this video transcript: fix punctuation and paragraph breaks, keep the [mm:ss] timestamps, do not change meaning. Source: ${url}\n\n${transcript.slice(0, 30000)}`
            : `নিচের ভিডিও ট্রান্সক্রিপ্টটি বাংলায় সারাংশ করো। মূল পয়েন্টগুলো বুলেটে দাও, গুরুত্বপূর্ণ জায়গায় [mm:ss] টাইমস্ট্যাম্প উল্লেখ করো, আর শেষে এক লাইনে মূল বার্তা দাও।\nSource: ${url}\n\n${transcript.slice(0, 30000)}`;
        saveTitle = mode === "transcript" ? `Clean transcript: ${url.slice(0, 50)}` : `Bangla summary: ${url.slice(0, 50)}`;
      }
    } else {
      const fetched = await amarFetchUrl(url);
      if (fetched.slice(0, 1024).includes("%PDF") || /\.pdf(?:[?#]|$)/i.test(url)) {
        linkStatus = amarT(
          "PDF detected — binary PDFs cannot be read here, so the account is asked to open the link.",
          "PDF পাওয়া গেছে — বাইনারি PDF এখানে পড়া যায় না, তাই অ্যাকাউন্টকে লিংক খুলতে বলা হচ্ছে।"
        );
        prompt = fallbackPrompt("PDF link.");
        saveTitle = `PDF link: ${url.slice(0, 60)}`;
      } else {
        const { title, text } = htmlToText(fetched);
        if (text.length < 50) {
          linkStatus = amarT(
            "Could not extract readable text — asking the account to open the link instead.",
            "পড়ার মতো টেক্সট পাওয়া যায়নি — অ্যাকাউন্টকে লিংক খুলতে বলা হচ্ছে।"
          );
          prompt = fallbackPrompt("Webpage text extraction failed.");
          saveTitle = `Link: ${url.slice(0, 60)}`;
        } else {
          linkResult = text.slice(0, 20000);
          addKnowledge(title || url.slice(0, 60), text.slice(0, 60000), url, "link");
          linkStatus = amarT("Page text saved to Knowledge.", "পেজের টেক্সট জ্ঞানভাণ্ডারে সেভ হয়েছে।");
          prompt =
            mode === "transcript"
              ? `Clean up and structure the following webpage text (headings, paragraphs), keeping all facts. Source: ${url}\n\n${text.slice(0, 30000)}`
              : `নিচের ওয়েবপেজের লেখাটি বাংলায় সারাংশ করো। মূল পয়েন্ট বুলেটে, গুরুত্বপূর্ণ সংখ্যা/তারিখ আলাদা করে, শেষে এক লাইনে মূল বার্তা দাও।\nTitle: ${title}\nSource: ${url}\n\n${text.slice(0, 30000)}`;
          saveTitle = mode === "transcript" ? `Clean text: ${title || url.slice(0, 50)}` : `Bangla summary: ${title || url.slice(0, 50)}`;
        }
      }
    }
  } catch (err) {
    linkStatus = `${amarT("Fetch failed", "আনা যায়নি")}: ${err instanceof Error ? err.message : String(err)} — ${amarT("asking the account to open the link instead.", "অ্যাকাউন্টকে লিংক খুলতে বলা হচ্ছে।")}`;
    prompt = fallbackPrompt("Direct fetch failed.");
    saveTitle = `Link: ${url.slice(0, 60)}`;
  }

  linkBusy = false;
  cb.rerender();
  const reply = await dispatchPrompt(state, cb, linkAccountKey, prompt, {
    saveReplyTitle: saveTitle,
    kind: mode === "transcript" ? "transcript" : "summary",
    source: url,
    skipVariables: true,
  });
  if (reply) {
    if (mode === "summary") linkResult = reply;
    linkStatus = amarT("Answer saved to Knowledge.", "উত্তর জ্ঞানভাণ্ডারে সেভ হয়েছে।");
    cb.rerender();
  } else if (panelOpen) {
    // Copy+open path closes the panel; if still open it was cancelled.
  } else {
    addKnowledge(
      saveTitle,
      `${amarT("Summary/transcript requested from the account — the answer is in that account's chat. Prompt:", "অ্যাকাউন্টের কাছে সারাংশ/ট্রান্সক্রিপ্ট চাওয়া হয়েছে — উত্তর সেই অ্যাকাউন্টের চ্যাটে আছে। প্রম্পট:")}\n\n${prompt.slice(0, 4000)}`,
      url,
      "summary"
    );
  }
}

function bindAmarToolsEvents(state: ManagerSnapshot, cb: AmarCallbacks): void {
  const rerender = () => cb.rerender();
  const on = (selector: string, fn: (el: HTMLElement) => void) =>
    document.querySelectorAll<HTMLElement>(selector).forEach((el) =>
      el.addEventListener("click", () => fn(el))
    );

  // Dashboard + workspace assignment (shared attributes)
  const metaField = (attr: string, apply: (meta: AmarAccountMeta, value: string) => void) => {
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[data-amar-meta-${attr}]`).forEach((el) => {
      el.addEventListener("change", () => {
        const key = el.dataset[`amarMeta${attr[0].toUpperCase()}${attr.slice(1)}`] || "";
        if (!key) return;
        apply(ensureMeta(key), el.value);
        saveState();
        cb.showToast(amarT("Saved", "সেভ হয়েছে"));
        rerender();
      });
    });
  };
  metaField("note", (m, v) => (m.note = v));
  metaField("tags", (m, v) => (m.tags = v.split(",").map((t) => t.trim()).filter(Boolean)));
  metaField("reset", (m, v) => (m.limitReset = v));
  metaField("workspace", (m, v) => (m.workspace = v));
  on("[data-amar-dash-open]", (el) => {
    const acc = state.accounts.find((a) => accountKey(a) === el.dataset.amarDashOpen);
    if (!acc) return;
    trackAmarAccountUse(acc.providerId, acc.uuid, "open");
    closeAmarPanel();
    void cb.openAccount(acc.providerId, acc.uuid);
    rerender();
  });
  on("[data-amar-meta-done]", (el) => {
    const meta = ensureMeta(el.dataset.amarMetaDone || "");
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    meta.doneUntilMs = tomorrow.getTime();
    saveState();
    cb.showToast(amarT("Done — hidden till tomorrow 9am", "Done — আগামীকাল সকাল ৯টা পর্যন্ত লুকানো"));
    rerender();
  });
  on("[data-amar-meta-snooze]", (el) => {
    ensureMeta(el.dataset.amarMetaSnooze || "").snoozeUntilMs = Date.now() + 60 * 60 * 1000;
    saveState();
    cb.showToast(amarT("Snoozed for 1 hour", "১ ঘণ্টা স্নুজ"));
    rerender();
  });
  on("[data-amar-meta-clear]", (el) => {
    const meta = ensureMeta(el.dataset.amarMetaClear || "");
    meta.doneUntilMs = 0;
    meta.snoozeUntilMs = 0;
    saveState();
    rerender();
  });

  // Link tab
  draftInput("#amar-link-url", (v) => (linkUrlDraft = v));
  draftInput("#amar-link-account", (v) => (linkAccountKey = v));
  on("[data-amar-link-summary]", () => void runLink(state, cb, "summary"));
  on("[data-amar-link-transcript]", () => void runLink(state, cb, "transcript"));
  on("[data-amar-link-copy]", async () => {
    cb.showToast((await copyText(linkResult)) ? amarT("Copied", "কপি হয়েছে") : amarT("Copy failed", "কপি হয়নি"));
  });

  // Workspace tab
  draftInput("#amar-ws-name", (v) => (wsNameDraft = v));
  draftInput("#amar-ws-color", (v) => (wsColorDraft = v));
  draftInput("#amar-session-name", (v) => (sessionNameDraft = v));
  draftInput("#amar-rule-domain", (v) => (ruleDomainDraft = v));
  draftInput("#amar-rule-account", (v) => (ruleAccountKey = v));
  draftInput("#amar-route-url", (v) => (routeUrlDraft = v));
  on("[data-amar-ws-active]", (el) => {
    amarState.activeWorkspace = el.dataset.amarWsActive || "all";
    saveState();
    rerender();
  });
  on("[data-amar-ws-add]", () => {
    const name = wsNameDraft.trim();
    if (!name) {
      cb.showToast(amarT("Write a workspace name first", "আগে ওয়ার্কস্পেসের নাম লিখুন"));
      return;
    }
    amarState.workspaces = [...amarState.workspaces, { id: uid(), name, color: wsColorDraft }];
    wsNameDraft = "";
    saveState();
    rerender();
  });
  on("[data-amar-ws-delete]", (el) => {
    const id = el.dataset.amarWsDelete || "";
    amarState.workspaces = amarState.workspaces.filter((w) => w.id !== id);
    if (amarState.activeWorkspace === id) amarState.activeWorkspace = "all";
    for (const meta of Object.values(amarState.accountMeta)) {
      if (meta.workspace === id) meta.workspace = "";
    }
    saveState();
    rerender();
  });
  on("[data-amar-session-check]", (el) => {
    const key = el.dataset.amarSessionCheck || "";
    sessionChecked = sessionChecked.includes(key)
      ? sessionChecked.filter((k) => k !== key)
      : [...sessionChecked, key];
    rerender();
  });
  on("[data-amar-session-create]", () => {
    if (sessionChecked.length === 0) {
      cb.showToast(amarT("Tick at least one account", "কমপক্ষে একটি অ্যাকাউন্ট টিক দিন"));
      return;
    }
    amarState.sessionSets = [
      ...amarState.sessionSets,
      { id: uid(), name: sessionNameDraft.trim() || `Set ${amarState.sessionSets.length + 1}`, keys: [...sessionChecked] },
    ];
    sessionNameDraft = "";
    sessionChecked = [];
    saveState();
    cb.showToast(amarT("Session set saved", "সেশন সেট সেভ হয়েছে"));
    rerender();
  });
  const sessionAccounts = (id: string): AccountRecord[] => {
    const set = amarState.sessionSets.find((s) => s.id === id);
    if (!set) return [];
    return set.keys
      .map((k) => state.accounts.find((a) => accountKey(a) === k))
      .filter((a): a is AccountRecord => Boolean(a));
  };
  const sessionListText = (id: string): string => {
    const set = amarState.sessionSets.find((s) => s.id === id);
    const names = sessionAccounts(id).map((a) => `${a.alias} · ${providerName(state, a)}`);
    return `${set?.name ?? "Session set"}\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}`;
  };
  on("[data-amar-session-copy]", async (el) => {
    cb.showToast(
      (await copyText(sessionListText(el.dataset.amarSessionCopy || "")))
        ? amarT("List copied", "তালিকা কপি হয়েছে")
        : amarT("Copy failed", "কপি হয়নি")
    );
  });
  on("[data-amar-session-open-first]", async (el) => {
    const accounts = sessionAccounts(el.dataset.amarSessionOpenFirst || "");
    if (accounts.length === 0) return;
    await copyText(sessionListText(el.dataset.amarSessionOpenFirst || ""));
    cb.showToast(amarT("List copied — opening first account", "তালিকা কপি — প্রথম অ্যাকাউন্ট খুলছে"));
    trackAmarAccountUse(accounts[0].providerId, accounts[0].uuid, "open");
    closeAmarPanel();
    void cb.openAccount(accounts[0].providerId, accounts[0].uuid);
    rerender();
  });
  on("[data-amar-session-open-all]", async (el) => {
    const accounts = sessionAccounts(el.dataset.amarSessionOpenAll || "");
    if (accounts.length === 0) return;
    closeAmarPanel();
    rerender();
    for (const acc of accounts) {
      trackAmarAccountUse(acc.providerId, acc.uuid, "open");
      await cb.openAccount(acc.providerId, acc.uuid);
      await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
    cb.showToast(amarT("All session accounts opened", "সেশনের সব অ্যাকাউন্ট খোলা হয়েছে"));
  });
  on("[data-amar-session-delete]", (el) => {
    amarState.sessionSets = amarState.sessionSets.filter((s) => s.id !== el.dataset.amarSessionDelete);
    saveState();
    rerender();
  });
  on("[data-amar-rule-add]", () => {
    const domain = ruleDomainDraft
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    const acc = resolveAccount(state, ruleAccountKey);
    if (!domain || !acc) {
      cb.showToast(amarT("Write a domain and pick an account", "ডোমেইন লিখুন ও অ্যাকাউন্ট বেছে নিন"));
      return;
    }
    amarState.linkRules = [
      ...amarState.linkRules.filter((r) => r.domain !== domain),
      { domain, accountKey: accountKey(acc) },
    ];
    ruleDomainDraft = "";
    saveState();
    rerender();
  });
  on("[data-amar-rule-delete]", (el) => {
    amarState.linkRules = amarState.linkRules.filter((_, i) => i !== Number(el.dataset.amarRuleDelete));
    saveState();
    rerender();
  });
  on("[data-amar-route-open]", async () => {
    const url = routeUrlDraft.trim();
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      routeStatus = amarT("Paste a full https:// link to test routing.", "রাউটিং পরীক্ষায় পুরো https:// লিংক দিন।");
      rerender();
      return;
    }
    const rule = amarState.linkRules.find((r) => host === r.domain || host.endsWith(`.${r.domain}`));
    const acc = rule ? state.accounts.find((a) => accountKey(a) === rule.accountKey) : undefined;
    if (!rule || !acc) {
      routeStatus = amarT(`No rule matches ${host} — link copied.`, `${host}-এর জন্য কোনো রুল নেই — লিংক কপি হয়েছে।`);
      await copyText(url);
      rerender();
      return;
    }
    routeStatus = `${host} → ${acc.alias} · ${providerName(state, acc)}`;
    await copyText(url);
    cb.showToast(amarT("Link copied — opening routed account", "লিংক কপি — রাউট করা অ্যাকাউন্ট খুলছে"));
    trackAmarAccountUse(acc.providerId, acc.uuid, "open");
    closeAmarPanel();
    void cb.openAccount(acc.providerId, acc.uuid);
    rerender();
  });
  const hibernateEl = document.querySelector<HTMLSelectElement>("#amar-hibernate");
  hibernateEl?.addEventListener("change", () => {
    amarState.hibernateMinutes = Number(hibernateEl.value) || 0;
    saveState();
    cb.showToast(
      amarState.hibernateMinutes === 0
        ? amarT("Hibernation off", "হাইবারনেশন বন্ধ")
        : amarT(`Hibernate after ${amarState.hibernateMinutes} minutes idle`, `${amarState.hibernateMinutes} মিনিট অলস থাকলে হাইবারনেট`)
    );
    rerender();
  });

  bindKnowledgeDebateQuick(state, cb);
}

function cleanBanglishLocally(text: string): string {
  let out = text.trim().replace(/\s+/g, " ");
  out = out.replace(/\s+([,.!?;:])/g, "$1");
  out = out.replace(/([,.!?;:])([A-Za-z])/g, "$1 $2");
  out = out.replace(/\bi\b/g, "I");
  out = out.replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (m) => m.toUpperCase());
  if (out && !/[.!?]$/.test(out)) out += ".";
  return out;
}

async function askGemini(prompt: string): Promise<string> {
  const apiKey = geminiKey();
  if (!apiKey) throw new Error(amarT("Save your Gemini API key first (Quick tab).", "আগে Gemini API key সেভ করুন (কুইক ট্যাব)।"));
  const model =
    geminiModelDraft.trim() ||
    (() => {
      try {
        return localStorage.getItem(GEMINI_MODEL_STORAGE) || "gemini-2.0-flash";
      } catch {
        return "gemini-2.0-flash";
      }
    })();
  let finalPrompt = prompt;
  if (amarState.redactEnabled) finalPrompt = redactAmarSecrets(finalPrompt).text;
  const raw = await invoke<unknown>("amar_gemini_chat", { apiKey, model, prompt: finalPrompt });
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const field of ["text", "answer", "content", "body"]) {
      if (typeof obj[field] === "string") return obj[field] as string;
    }
  }
  return "";
}

let ttsVoicesHooked = false;

function bindKnowledgeDebateQuick(state: ManagerSnapshot, cb: AmarCallbacks): void {
  const rerender = () => cb.rerender();
  const on = (selector: string, fn: (el: HTMLElement) => void) =>
    document.querySelectorAll<HTMLElement>(selector).forEach((el) =>
      el.addEventListener("click", () => fn(el))
    );

  // Knowledge
  const searchEl = document.querySelector<HTMLInputElement>("#amar-knowledge-search");
  searchEl?.addEventListener("input", () => {
    knowledgeSearch = searchEl.value;
    rerender();
    const next = document.querySelector<HTMLInputElement>("#amar-knowledge-search");
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });
  draftInput("#amar-knowledge-title", (v) => (knowledgeTitleDraft = v));
  draftInput("#amar-knowledge-body", (v) => (knowledgeBodyDraft = v));
  draftInput("#amar-knowledge-source", (v) => (knowledgeSourceDraft = v));
  draftInput("#amar-knowledge-kind", (v) => (knowledgeKindDraft = v));
  draftInput("#amar-knowledge-question", (v) => (knowledgeQuestionDraft = v));
  draftInput("#amar-knowledge-account", (v) => (knowledgeAccountKey = v));
  on("[data-amar-goto-library]", () => {
    activeTab = "library";
    rerender();
  });
  on("[data-amar-knowledge-add]", () => {
    const body = knowledgeBodyDraft.trim() || knowledgeSourceDraft.trim();
    if (!body) {
      cb.showToast(amarT("Write a note or paste a link first", "আগে নোট লিখুন বা লিংক দিন"));
      return;
    }
    addKnowledge(
      knowledgeTitleDraft.trim() || body.slice(0, 60),
      body,
      knowledgeSourceDraft.trim(),
      knowledgeKindDraft
    );
    knowledgeTitleDraft = "";
    knowledgeBodyDraft = "";
    knowledgeSourceDraft = "";
    cb.showToast(amarT("Saved to Knowledge", "জ্ঞানভাণ্ডারে সেভ হয়েছে"));
    rerender();
  });
  document.querySelectorAll<HTMLInputElement>("[data-amar-knowledge-check]").forEach((el) => {
    el.addEventListener("change", () => {
      const id = el.dataset.amarKnowledgeCheck || "";
      knowledgeSelected = el.checked
        ? Array.from(new Set([...knowledgeSelected, id]))
        : knowledgeSelected.filter((x) => x !== id);
      rerender();
    });
  });
  on("[data-amar-knowledge-copy]", async (el) => {
    const text = knowledgeBundleText(state, [el.dataset.amarKnowledgeCopy || ""]);
    cb.showToast((await copyText(text)) ? amarT("Copied", "কপি হয়েছে") : amarT("Copy failed", "কপি হয়নি"));
  });
  on("[data-amar-knowledge-send]", async (el) => {
    const bundle = knowledgeBundleText(state, [el.dataset.amarKnowledgeSend || ""]);
    const question = knowledgeQuestionDraft.trim() || amarT("Use the context below and help me with it. Answer in Bangla.", "নিচের কনটেক্সট ব্যবহার করে সাহায্য করো। বাংলায় উত্তর দাও।");
    const reply = await dispatchPrompt(state, cb, knowledgeAccountKey, `${question}\n\n--- Context ---\n${bundle}`, {
      saveReplyTitle: `Knowledge answer: ${question.slice(0, 50)}`,
      kind: "summary",
      skipVariables: true,
    });
    if (reply) cb.showToast(amarT("Answer saved to Knowledge", "উত্তর জ্ঞানভাণ্ডারে সেভ হয়েছে"));
  });
  on("[data-amar-knowledge-delete]", (el) => {
    const id = el.dataset.amarKnowledgeDelete || "";
    amarState.knowledge = amarState.knowledge.filter((k) => k.id !== id);
    knowledgeSelected = knowledgeSelected.filter((x) => x !== id);
    saveState();
    rerender();
  });
  on("[data-amar-knowledge-bundle-copy]", async () => {
    if (knowledgeSelected.length === 0) {
      cb.showToast(amarT("Tick at least one item first", "আগে কমপক্ষে একটি টিক দিন"));
      return;
    }
    const question = knowledgeQuestionDraft.trim();
    const text = `${question ? `${question}\n\n` : ""}--- Context ---\n${knowledgeBundleText(state, knowledgeSelected)}`;
    cb.showToast(
      (await copyText(text))
        ? amarT("Context bundle copied — paste into any AI", "কনটেক্সট বান্ডল কপি — যেকোনো AI-তে পেস্ট করুন")
        : amarT("Copy failed", "কপি হয়নি")
    );
  });
  on("[data-amar-knowledge-bundle-send]", async () => {
    if (knowledgeSelected.length === 0) {
      cb.showToast(amarT("Tick at least one item first", "আগে কমপক্ষে একটি টিক দিন"));
      return;
    }
    const question =
      knowledgeQuestionDraft.trim() ||
      amarT("Use the context below and help me with it. Answer in Bangla.", "নিচের কনটেক্সট ব্যবহার করে সাহায্য করো। বাংলায় উত্তর দাও।");
    const reply = await dispatchPrompt(
      state,
      cb,
      knowledgeAccountKey,
      `${question}\n\n--- Context ---\n${knowledgeBundleText(state, knowledgeSelected)}`,
      { saveReplyTitle: `Knowledge answer: ${question.slice(0, 50)}`, kind: "summary", skipVariables: true }
    );
    if (reply) cb.showToast(amarT("Answer saved to Knowledge", "উত্তর জ্ঞানভাণ্ডারে সেভ হয়েছে"));
  });

  // Debate
  draftInput("#amar-debate-topic", (v) => (debateTopicDraft = v));
  draftInput("#amar-debate-reviewer", (v) => (debateReviewerKey = v));
  document.querySelectorAll<HTMLTextAreaElement>("[data-amar-debate-text]").forEach((el) => {
    el.addEventListener("input", () => {
      const i = Number(el.dataset.amarDebateText);
      if (debateAnswers[i]) debateAnswers[i].text = el.value;
    });
  });
  document.querySelectorAll<HTMLInputElement>("[data-amar-debate-source]").forEach((el) => {
    el.addEventListener("input", () => {
      const i = Number(el.dataset.amarDebateSource);
      if (debateAnswers[i]) debateAnswers[i].source = el.value;
    });
  });
  on("[data-amar-debate-blind]", () => {
    debateBlind = !debateBlind;
    rerender();
  });
  on("[data-amar-debate-add]", () => {
    debateAnswers = [...debateAnswers, { source: "", text: "", votes: 0 }];
    rerender();
  });
  on("[data-amar-debate-remove]", (el) => {
    debateAnswers = debateAnswers.filter((_, i) => i !== Number(el.dataset.amarDebateRemove));
    rerender();
  });
  on("[data-amar-debate-vote]", (el) => {
    const ans = debateAnswers[Number(el.dataset.amarDebateVote)];
    if (ans) ans.votes += 1;
    rerender();
  });
  on("[data-amar-debate-winner]", (el) => {
    const i = Number(el.dataset.amarDebateWinner);
    const ans = debateAnswers[i];
    if (!ans || !ans.text.trim()) {
      cb.showToast(amarT("Paste that answer first", "আগে সেই উত্তরটি পেস্ট করুন"));
      return;
    }
    const title = `Debate winner ${debateLabel(i)}${debateTopicDraft.trim() ? `: ${debateTopicDraft.trim().slice(0, 50)}` : ""}`;
    addKnowledge(title, ans.text.trim(), "", "debate");
    amarState.library = [
      { id: uid(), title, body: ans.text.trim(), folder: "Debate", createdAtMs: Date.now() },
      ...amarState.library,
    ];
    saveState();
    cb.showToast(amarT("Winner saved to Knowledge + Library", "বিজয়ী জ্ঞানভাণ্ডার + লাইব্রেরিতে সেভ হয়েছে"));
    rerender();
  });
  on("[data-amar-debate-review]", async () => {
    const filled = debateAnswers.filter((a) => a.text.trim());
    if (filled.length < 2) {
      cb.showToast(amarT("Paste at least two answers first", "আগে কমপক্ষে দুটি উত্তর পেস্ট করুন"));
      return;
    }
    const labelled = debateAnswers
      .map((a, i) =>
        a.text.trim()
          ? `--- Answer ${debateLabel(i)}${!debateBlind && a.source ? ` (from ${a.source})` : ""} ---\n${a.text.trim()}`
          : ""
      )
      .filter(Boolean)
      .join("\n\n");
    const prompt = `You are a shadow reviewer. Several AIs answered the same question. Critique each answer (mistakes, missing facts, clarity), pick the strongest parts, and write one final merged best answer. Answer in Bangla if the question is Bangla/Banglish, otherwise in English.\n\nQuestion:\n${debateTopicDraft.trim() || "(not given)"}\n\n${labelled}`;
    debateBusy = true;
    rerender();
    const reply = await dispatchPrompt(state, cb, debateReviewerKey, prompt, {
      saveReplyTitle: `Debate review: ${debateTopicDraft.trim().slice(0, 50)}`,
      kind: "debate",
      skipVariables: true,
    });
    debateBusy = false;
    if (reply) {
      debateResult = reply;
      cb.showToast(amarT("Reviewer result saved to Knowledge", "রিভিউয়ারের ফলাফল জ্ঞানভাণ্ডারে সেভ হয়েছে"));
    }
    if (panelOpen) rerender();
  });
  on("[data-amar-debate-copy-result]", async () => {
    cb.showToast((await copyText(debateResult)) ? amarT("Copied", "কপি হয়েছে") : amarT("Copy failed", "কপি হয়নি"));
  });

  // Quick: Gemini BYOK
  draftInput("#amar-gemini-prompt", (v) => (geminiPromptDraft = v));
  draftInput("#amar-banglish", (v) => (banglishDraft = v));
  draftInput("#amar-tts-text", (v) => (ttsDraft = v));
  draftInput("#amar-screenshot-question", (v) => (screenshotQuestionDraft = v));
  const modelEl = document.querySelector<HTMLInputElement>("#amar-gemini-model");
  modelEl?.addEventListener("change", () => {
    geminiModelDraft = modelEl.value.trim();
    try {
      localStorage.setItem(GEMINI_MODEL_STORAGE, geminiModelDraft);
    } catch {
      // ignore
    }
  });
  const langEl = document.querySelector<HTMLSelectElement>("#amar-gemini-lang");
  langEl?.addEventListener("change", () => {
    geminiAnswerLang = langEl.value === "en" ? "en" : langEl.value === "same" ? "same" : "bn";
  });
  on("[data-amar-gemini-key-save]", () => {
    const keyEl = document.querySelector<HTMLInputElement>("#amar-gemini-key");
    const value = keyEl?.value.trim() || "";
    if (!value) {
      cb.showToast(amarT("Paste your Gemini API key first", "আগে Gemini API key পেস্ট করুন"));
      return;
    }
    try {
      localStorage.setItem(GEMINI_KEY_STORAGE, value);
    } catch {
      cb.showToast(amarT("Could not save the key on this device", "এই ডিভাইসে key সেভ করা যায়নি"));
      return;
    }
    cb.showToast(amarT("Key saved on this device only", "Key শুধু এই ডিভাইসে সেভ হয়েছে"));
    rerender();
  });
  on("[data-amar-gemini-key-clear]", () => {
    try {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch {
      // ignore
    }
    cb.showToast(amarT("Key cleared", "Key মুছে গেছে"));
    rerender();
  });
  const runGemini = async (prompt: string, apply: (answer: string) => void) => {
    geminiBusy = true;
    geminiError = "";
    rerender();
    try {
      const answer = await askGemini(prompt);
      if (!answer.trim()) throw new Error(amarT("Gemini returned an empty answer", "Gemini খালি উত্তর দিয়েছে"));
      apply(answer.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      geminiError = /429|quota|rate/i.test(msg)
        ? `${amarT("Gemini quota/rate limit hit — wait a bit or check your key's free tier.", "Gemini কোটা/রেট লিমিট শেষ — একটু অপেক্ষা করুন বা key-এর ফ্রি টিয়ার দেখুন।")} (${msg})`
        : msg;
    }
    geminiBusy = false;
    rerender();
  };
  on("[data-amar-gemini-ask]", () => {
    const prompt = geminiPromptDraft.trim();
    if (!prompt) {
      cb.showToast(amarT("Write your question first", "আগে প্রশ্ন লিখুন"));
      return;
    }
    const suffix =
      geminiAnswerLang === "bn"
        ? "\n\nAnswer in Bangla (বাংলায় উত্তর দাও)."
        : geminiAnswerLang === "en"
          ? "\n\nAnswer in English."
          : "";
    void runGemini(prompt + suffix, (answer) => (geminiAnswer = answer));
  });
  on("[data-amar-gemini-copy]", async () => {
    cb.showToast((await copyText(geminiAnswer)) ? amarT("Copied", "কপি হয়েছে") : amarT("Copy failed", "কপি হয়নি"));
  });
  on("[data-amar-gemini-save]", () => {
    if (!geminiAnswer) return;
    addKnowledge(`Gemini: ${geminiPromptDraft.trim().slice(0, 50)}`, geminiAnswer, "", "gemini");
    cb.showToast(amarT("Saved to Knowledge", "জ্ঞানভাণ্ডারে সেভ হয়েছে"));
  });
  on("[data-amar-gemini-to-tts]", () => {
    ttsDraft = geminiAnswer;
    rerender();
  });

  // Quick: Banglish cleaner
  on("[data-amar-banglish-clean]", () => {
    banglishOutput = cleanBanglishLocally(banglishDraft);
    rerender();
  });
  on("[data-amar-banglish-gemini-bn]", () => {
    if (!banglishDraft.trim()) return;
    void runGemini(
      `নিচের বাংলিশ (ইংরেজি হরফে বাংলা) লেখাটিকে পরিষ্কার, স্বাভাবিক বাংলা হরফে লিখে দাও। শুধু রূপান্তরিত লেখাটি দাও, ব্যাখ্যা নয়।\n\n${banglishDraft.trim()}`,
      (answer) => (banglishOutput = answer)
    );
  });
  on("[data-amar-banglish-gemini-en]", () => {
    if (!banglishDraft.trim()) return;
    void runGemini(
      `Rewrite the following Banglish (Bangla written in English letters) as clean, natural English. Give only the rewritten text, no explanation.\n\n${banglishDraft.trim()}`,
      (answer) => (banglishOutput = answer)
    );
  });
  on("[data-amar-banglish-copy]", async () => {
    cb.showToast((await copyText(banglishOutput)) ? amarT("Copied", "কপি হয়েছে") : amarT("Copy failed", "কপি হয়নি"));
  });
  on("[data-amar-banglish-to-prompt]", () => {
    geminiPromptDraft = banglishOutput;
    rerender();
  });

  // Quick: TTS
  if ("speechSynthesis" in window && !ttsVoicesHooked) {
    ttsVoicesHooked = true;
    window.speechSynthesis.onvoiceschanged = () => {
      if (panelOpen && activeTab === "quick") rerender();
    };
  }
  const voiceEl = document.querySelector<HTMLSelectElement>("#amar-tts-voice");
  voiceEl?.addEventListener("change", () => (ttsVoiceUri = voiceEl.value));
  const rateEl = document.querySelector<HTMLInputElement>("#amar-tts-rate");
  rateEl?.addEventListener("input", () => (ttsRate = Number(rateEl.value) || 1));
  on("[data-amar-tts-speak]", () => {
    const text = ttsDraft.trim();
    if (!text) {
      cb.showToast(amarT("Paste text to hear first", "আগে শোনার লেখা পেস্ট করুন"));
      return;
    }
    if (!("speechSynthesis" in window)) {
      cb.showToast(amarT("Text-to-speech is not available in this WebView", "এই WebView-তে টেক্সট-টু-স্পিচ নেই"));
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = banglaVoices();
    const chosen =
      voices.find((v) => v.voiceURI === ttsVoiceUri) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("bn"));
    if (chosen) {
      utter.voice = chosen;
      utter.lang = chosen.lang;
    } else {
      utter.lang = /[\u0980-\u09FF]/.test(text) ? "bn-BD" : "en-US";
    }
    utter.rate = ttsRate;
    window.speechSynthesis.speak(utter);
  });
  on("[data-amar-tts-stop]", () => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  });

  // Quick: screenshot ask
  on("[data-amar-screenshot]", async () => {
    screenshotBusy = true;
    rerender();
    try {
      const raw = await invoke<unknown>("amar_screenshot");
      let value = "";
      if (typeof raw === "string") value = raw;
      else if (raw && typeof raw === "object") {
        const obj = raw as Record<string, unknown>;
        value = String(obj.dataUrl ?? obj.image ?? obj.base64 ?? obj.path ?? "");
      }
      if (!value) throw new Error(amarT("Screenshot came back empty", "স্ক্রিনশট খালি এসেছে"));
      screenshotDataUrl = value.startsWith("data:")
        ? value
        : /^[A-Za-z0-9+/=]+$/.test(value.slice(0, 100))
          ? `data:image/png;base64,${value}`
          : "";
      if (!screenshotDataUrl) {
        cb.showToast(`${amarT("Screenshot saved at", "স্ক্রিনশট সেভ হয়েছে")}: ${value}`);
      }
    } catch (err) {
      cb.showToast(
        `${amarT("Screenshot failed — paste or choose an image instead", "স্ক্রিনশট হয়নি — ছবি পেস্ট বা বেছে নিন")}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    screenshotBusy = false;
    rerender();
  });
  const readImageFile = (file: File | Blob) => {
    const reader = new FileReader();
    reader.onload = () => {
      screenshotDataUrl = String(reader.result || "");
      rerender();
    };
    reader.readAsDataURL(file);
  };
  const shotFileEl = document.querySelector<HTMLInputElement>("#amar-screenshot-file");
  shotFileEl?.addEventListener("change", () => {
    const file = shotFileEl.files?.[0];
    if (file) readImageFile(file);
  });
  on("[data-amar-screenshot-clipboard]", async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) {
          readImageFile(await item.getType(type));
          return;
        }
      }
      cb.showToast(amarT("No image in the clipboard — copy a screenshot first", "ক্লিপবোর্ডে ছবি নেই — আগে স্ক্রিনশট কপি করুন"));
    } catch {
      cb.showToast(amarT("Clipboard image read not allowed — choose the image file instead", "ক্লিপবোর্ড থেকে ছবি পড়া যায়নি — ছবির ফাইল বেছে নিন"));
    }
  });
  on("[data-amar-screenshot-copy]", async () => {
    const question =
      screenshotQuestionDraft.trim() ||
      amarT("Explain this screenshot in Bangla. What should I do next?", "এই স্ক্রিনশটটি বাংলায় বোঝাও। এরপর আমি কী করব?");
    if (screenshotDataUrl) {
      try {
        const blob = await (await fetch(screenshotDataUrl)).blob();
        const pngBlob =
          blob.type === "image/png"
            ? blob
            : await new Promise<Blob>((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                  const canvas = document.createElement("canvas");
                  canvas.width = img.width;
                  canvas.height = img.height;
                  canvas.getContext("2d")?.drawImage(img, 0, 0);
                  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("convert"))), "image/png");
                };
                img.onerror = reject;
                img.src = screenshotDataUrl;
              });
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/png": pngBlob,
            "text/plain": new Blob([question], { type: "text/plain" }),
          }),
        ]);
        cb.showToast(
          amarT(
            "Image + question copied — paste into the AI account (web accounts need your paste)",
            "ছবি + প্রশ্ন কপি — AI অ্যাকাউন্টে পেস্ট করুন (ওয়েব অ্যাকাউন্টে নিজে পেস্ট করতে হয়)"
          )
        );
        return;
      } catch {
        // fall through to text-only copy
      }
    }
    const ok = await copyText(question);
    cb.showToast(
      ok
        ? amarT("Question copied — paste the image into the account yourself, then the question", "প্রশ্ন কপি — ছবিটি নিজে অ্যাকাউন্টে পেস্ট করে তারপর প্রশ্নটি পেস্ট করুন")
        : amarT("Copy failed", "কপি হয়নি")
    );
  });
  on("[data-amar-screenshot-download]", () => {
    if (!screenshotDataUrl) return;
    const a = document.createElement("a");
    a.href = screenshotDataUrl;
    a.download = `munajat-screenshot-${Date.now()}.png`;
    a.click();
  });

  // Settings: app update
  on("[data-amar-update-check]", () => {
    void checkAmarUpdate(true, cb.showToast);
  });
  on("[data-amar-update-auto]", () => {
    const prefs = loadUpdatePrefs();
    prefs.autoCheck = !prefs.autoCheck;
    saveUpdatePrefs(prefs);
    rerender();
  });

  // Settings: language / redaction / export / import
  on("[data-amar-lang]", (el) => {
    amarState.lang = el.dataset.amarLang === "bn" ? "bn" : "en";
    saveState();
    rerender();
  });
  on("[data-amar-redact-toggle]", () => {
    amarState.redactEnabled = !amarState.redactEnabled;
    saveState();
    rerender();
  });
  on("[data-amar-export]", () => {
    // Full Tools state; the Gemini key is not part of it, by design.
    const exportState = structuredClone(amarState);
    exportState.license = { ...exportState.license, code: "" };
    const blob = new Blob([JSON.stringify(exportState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `munajat-tools-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    cb.showToast(amarT("Tools data exported (no Gemini key inside)", "টুলস ডেটা এক্সপোর্ট হয়েছে (Gemini key নেই)"));
  });
  const importEl = document.querySelector<HTMLInputElement>("#amar-import-file");
  importEl?.addEventListener("change", async () => {
    const file = importEl.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<AmarState>;
      if (!parsed || typeof parsed !== "object") throw new Error("not an object");
      const localLicense = amarState.license;
      const localBiometric = amarState.biometricEnabled;
      amarState = normalizeState(parsed);
      amarState.license = localLicense; // never import a license/biometric state
      amarState.biometricEnabled = localBiometric;
      saveState();
      cb.showToast(amarT("Tools data imported", "টুলস ডেটা ইমপোর্ট হয়েছে"));
      rerender();
    } catch (err) {
      cb.showToast(
        `${amarT("Import failed — is this a Munajat Tools JSON?", "ইমপোর্ট হয়নি — এটি কি Munajat Tools JSON?")} (${err instanceof Error ? err.message : String(err)})`
      );
    }
  });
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
  bindAmarToolsEvents(state, cb);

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
    const filled = fillAmarPromptVariables(applyAmarProfile(composeText));
    if (filled === null) { cb.showToast(amarT("Cancelled", "বাতিল করা হয়েছে")); return; }
    const ok = await copyText(filled);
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
      const filled = fillAmarPromptVariables(skillPrompt(skill, composeText));
      if (filled === null) { cb.showToast(amarT("Cancelled", "বাতিল করা হয়েছে")); return; }
      const prompt = filled;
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
      const filled = fillAmarPromptVariables(found.item.body);
      if (filled === null) { cb.showToast(amarT("Cancelled", "বাতিল করা হয়েছে")); return; }
      composeText = filled;
      composeTitle = found.item.title;
      rerender();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-amar-copy-item]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const found = findItem(btn.dataset.amarCopyItem || "");
      if (!found) return;
      const filled = fillAmarPromptVariables(applyAmarProfile(found.item.body));
      if (filled === null) { cb.showToast(amarT("Cancelled", "বাতিল করা হয়েছে")); return; }
      const ok = await copyText(filled);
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
