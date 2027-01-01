import { APP_NAME, APP_NAME_VERSION } from "./app_brand";
import type { AccountKey, AccountRecord, ManagerSnapshot, ProviderInfo } from "./types";
import { getLanguage } from "./i18n";
import {
  accountInActiveWorkspace,
  amarLang,
  amarT,
  applyAmarProfile,
  getAmarAccountMeta,
  getAmarActiveWorkspace,
  getAmarHomePicture,
  getAmarWorkspaces,
  getAmarRecentAccountKeys,
  isAmarBiometricEnabled,
  isAmarFavorite,
  isAmarRedactionEnabled,
  openAmarPanel,
  redactAmarSecrets,
  toggleAmarFavorite,
  trackAmarAccountUse,
} from "./amar_features";

export type PrimeCategory = "all" | "work" | "personal" | "research" | "creator";

export interface PrimeSitePreset {
  id: string;
  name: string;
  shortName: string;
  entryUrl: string;
  allowedHosts: string;
  tagline: string;
  accent: string;
  isBuiltin?: boolean;
  /** "work" presets are non-AI work sites launched as custom site accounts. */
  kind?: "ai" | "work";
}

export const PRIME_AI_PRESETS: PrimeSitePreset[] = [
  {
    id: "muse",
    name: "Muse",
    shortName: "Muse",
    entryUrl: "https://muse.ai/",
    allowedHosts: "",
    tagline: "Multi-agent AI workspace",
    accent: "#2563EB",
    isBuiltin: true,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    shortName: "GPT",
    entryUrl: "https://chatgpt.com/",
    allowedHosts: "auth.openai.com, openai.com",
    tagline: "OpenAI flagship chat",
    accent: "#10A37F",
  },
  {
    id: "gemini",
    name: "Gemini",
    shortName: "Gemini",
    entryUrl: "https://gemini.google.com/",
    allowedHosts: "accounts.google.com",
    tagline: "Google multimodal AI",
    accent: "#2563EB",
  },
  {
    id: "claude",
    name: "Claude",
    shortName: "Claude",
    entryUrl: "https://claude.ai/",
    allowedHosts: "accounts.google.com",
    tagline: "Anthropic coding & writing",
    accent: "#D97757",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DS",
    entryUrl: "https://chat.deepseek.com/",
    allowedHosts: "",
    tagline: "Deep reasoning assistant",
    accent: "#4D6BFE",
  },
  {
    id: "grok",
    name: "Grok",
    shortName: "Grok",
    entryUrl: "https://grok.com/",
    allowedHosts: "x.ai, accounts.x.ai",
    tagline: "Real-time AI from xAI",
    accent: "#334155",
  },
  {
    id: "manus",
    name: "Manus",
    shortName: "Manus",
    entryUrl: "https://manus.im/",
    allowedHosts: "manus.im, accounts.google.com",
    tagline: "Autonomous AI agent",
    accent: "#0F766E",
  },
  {
    id: "copilot",
    name: "Copilot",
    shortName: "Copilot",
    entryUrl: "https://copilot.microsoft.com/",
    allowedHosts: "microsoft.com, live.com, accounts.google.com",
    tagline: "Microsoft AI assistant",
    accent: "#7C3AED",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    shortName: "Pplx",
    entryUrl: "https://www.perplexity.ai/",
    allowedHosts: "perplexity.ai, accounts.google.com",
    tagline: "AI answer engine",
    accent: "#0891B2",
  },
  // Custom work tiles (non-AI): launched as isolated custom site accounts,
  // same flow as "+ Custom Site", so the login/session is saved per account.
  {
    id: "adobe-stock",
    name: "Adobe Stock Contributor",
    shortName: "Adobe Stock",
    entryUrl: "https://contributor.stock.adobe.com/",
    allowedHosts: "adobe.com, accounts.google.com",
    tagline: "Work tile · Stock uploads & sales",
    accent: "#EB1000",
    kind: "work",
  },
  {
    id: "dreamstime",
    name: "Dreamstime",
    shortName: "Dreamstime",
    entryUrl: "https://www.dreamstime.com/",
    allowedHosts: "dreamstime.com",
    tagline: "Work tile · Stock marketplace",
    accent: "#0E7490",
    kind: "work",
  },
  {
    id: "github",
    name: "GitHub",
    shortName: "GitHub",
    entryUrl: "https://github.com/",
    allowedHosts: "github.com",
    tagline: "Work tile · Code & releases",
    accent: "#24292F",
    kind: "work",
  },
  {
    id: "stock-studio",
    name: "Stock Studio",
    shortName: "Stock Studio",
    entryUrl: "https://stock.bulbulhub.com/",
    allowedHosts: "bulbulhub.com",
    tagline: "Work tile · All stock accounts tracker",
    accent: "#047857",
    kind: "work",
  },
];

export const PRIME_CATEGORIES: Array<{ id: PrimeCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "work", label: "Work" },
  { id: "personal", label: "Personal" },
  { id: "research", label: "Research" },
  { id: "creator", label: "Creator" },
];

const ACCOUNT_TAGS_STORAGE_KEY = "museprime_account_tags_v1";
const BROADCAST_HISTORY_KEY = "museprime_broadcast_history_v1";
const PRIVACY_PIN_KEY = "museprime_privacy_pin_hash_v1";

export interface BroadcastTargetResult {
  key: string;
  providerId: string;
  uuid: string;
  alias: string;
  providerName: string;
  mode: "native" | "web";
  status: "queued" | "sending" | "sent" | "opened" | "error";
  replyPreview?: string;
  errorText?: string;
  elapsedMs?: number;
}

export interface BroadcastHistoryItem {
  id: string;
  prompt: string;
  createdAtMs: number;
  targetCount: number;
  targetNames: string[];
}

export interface CompareColumnState {
  key: string;
  providerId: string;
  uuid: string;
  alias: string;
  providerName: string;
  mode: "native" | "web";
  status: "idle" | "running" | "done" | "web_ready" | "error";
  responseText: string;
  elapsedMs?: number;
  errorText?: string;
}

export interface PrimeHubCallbacks {
  rerender: () => void;
  showToast: (text: string) => void;
  openAccount: (providerId: string, uuid: string) => Promise<void> | void;
  quickLaunchPreset: (preset: PrimeSitePreset) => Promise<void> | void;
  openAddAccountModal: () => void;
  openCustomSiteModal: () => void;
  openPromptTemplatesModal: () => void;
  openAppearanceModal: () => void;
  openTab: (tab: "home" | "accounts" | "broadcast" | "compare" | "more") => void;
  isNativeAccount: (acc: AccountRecord) => boolean;
  sendNativeDirectPrompt: (providerId: string, uuid: string, prompt: string) => Promise<string>;
  saveNote: (title: string, content: string) => Promise<void> | void;
  onLockStateChange: () => void;
}

// Persistent state
const accountTags = new Map<string, Exclude<PrimeCategory, "all">>();
let activeHomeCategory: PrimeCategory = "all";
let activeAccountsCategory: PrimeCategory = "all";
let quickAddPickerOpen = false;
let homeSearchQuery = "";
let homeShowHidden = false;

// Broadcast state
let broadcastPrompt = "";
const broadcastSelectedKeys = new Set<string>();
let broadcastRunning = false;
let broadcastResults: BroadcastTargetResult[] = [];
let broadcastHistory: BroadcastHistoryItem[] = [];

// Compare state
let comparePrompt = "";
const compareSelectedKeys = new Set<string>();
let compareRunning = false;
let compareColumns: CompareColumnState[] = [];
let compareMobileActiveKey = "";

// Privacy Lock state
let privacyPinHash = "";
let privacyLocked = false;
let privacyPinEntry = "";
let privacyPinError = "";
let privacyModalOpen = false;
let privacyModalMode: "setup" | "disable" = "setup";
let privacyDraftPin = "";
let privacyDraftConfirm = "";
let privacyModalError = "";

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Hub labels follow Bangla if either the app language or the Tools
 * language is set to Bangla. */
function hubT(en: string, bn: string): string {
  try {
    if (getLanguage() === "bn" || amarLang() === "bn") return bn;
  } catch {
    // fall through to amarT
  }
  return amarT(en, bn);
}

export function accountTagKey(providerId: string, uuid: string): string {
  return `${providerId}:${uuid}`;
}

export function initPrimeHubState(): void {
  try {
    const rawTags = localStorage.getItem(ACCOUNT_TAGS_STORAGE_KEY);
    if (rawTags) {
      const parsed = JSON.parse(rawTags) as Record<string, string>;
      accountTags.clear();
      for (const [k, v] of Object.entries(parsed)) {
        if (v === "work" || v === "personal" || v === "research" || v === "creator") {
          accountTags.set(k, v);
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  try {
    const rawHistory = localStorage.getItem(BROADCAST_HISTORY_KEY);
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory) as BroadcastHistoryItem[];
      if (Array.isArray(parsed)) {
        broadcastHistory = parsed.slice(0, 12);
      }
    }
  } catch {
    // ignore
  }

  try {
    const storedHash = localStorage.getItem(PRIVACY_PIN_KEY) || "";
    privacyPinHash = storedHash;
    privacyLocked = Boolean(storedHash);
  } catch {
    privacyPinHash = "";
    privacyLocked = false;
  }
}

function saveAccountTags(): void {
  try {
    const obj: Record<string, string> = {};
    accountTags.forEach((v, k) => {
      obj[k] = v;
    });
    localStorage.setItem(ACCOUNT_TAGS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore
  }
}

function saveBroadcastHistory(): void {
  try {
    localStorage.setItem(BROADCAST_HISTORY_KEY, JSON.stringify(broadcastHistory.slice(0, 12)));
  } catch {
    // ignore
  }
}

async function hashPin(pin: string): Promise<string> {
  const input = `museprime:pin:v1:${pin}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback deterministic hash if WebCrypto unavailable
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a_${(h >>> 0).toString(16)}`;
}

export function getAccountCategory(providerId: string, uuid: string): Exclude<PrimeCategory, "all"> {
  return accountTags.get(accountTagKey(providerId, uuid)) ?? "personal";
}

export function cycleAccountCategory(providerId: string, uuid: string): Exclude<PrimeCategory, "all"> {
  const order: Array<Exclude<PrimeCategory, "all">> = ["personal", "work", "research", "creator"];
  const current = getAccountCategory(providerId, uuid);
  const next = order[(order.indexOf(current) + 1) % order.length];
  accountTags.set(accountTagKey(providerId, uuid), next);
  saveAccountTags();
  return next;
}

export function getActiveAccountsCategory(): PrimeCategory {
  return activeAccountsCategory;
}

export function setActiveAccountsCategory(cat: PrimeCategory): void {
  activeAccountsCategory = cat;
}

export function isPrivacyPinEnabled(): boolean {
  return Boolean(privacyPinHash);
}

export function isPrivacyLocked(): boolean {
  return privacyLocked && Boolean(privacyPinHash);
}

export function isPrivacyModalOpen(): boolean {
  return privacyModalOpen;
}

export function openPrivacyLockModal(): void {
  privacyModalMode = privacyPinHash ? "disable" : "setup";
  privacyDraftPin = "";
  privacyDraftConfirm = "";
  privacyModalError = "";
  privacyModalOpen = true;
}

export function lockWorkspaceNow(): boolean {
  if (!privacyPinHash) {
    openPrivacyLockModal();
    return false;
  }
  privacyLocked = true;
  privacyPinEntry = "";
  privacyPinError = "";
  return true;
}

// ---------------------------------------------------------------------------
// Crisp Official-Style Brand SVG Badges (works for built-in + custom AI sites)
// ---------------------------------------------------------------------------

export function detectAiBrandKey(provider: Pick<ProviderInfo, "id" | "name" | "shortName" | "entryUrl">): string | null {
  const haystack = `${provider.id} ${provider.name} ${provider.shortName} ${provider.entryUrl || ""}`.toLowerCase();
  if (haystack.includes("chatgpt") || haystack.includes("openai")) return "chatgpt";
  if (haystack.includes("claude") || haystack.includes("anthropic")) return "claude";
  if (haystack.includes("gemini")) return "gemini";
  if (haystack.includes("deepseek")) return "deepseek";
  if (haystack.includes("grok") || haystack.includes("x.ai")) return "grok";
  if (haystack.includes("manus")) return "manus";
  if (haystack.includes("perplexity")) return "perplexity";
  if (haystack.includes("copilot") || haystack.includes("microsoft.com")) return "copilot";
  if (haystack.includes("kimi") || haystack.includes("moonshot")) return "kimi";
  // Work tiles: match the custom provider created from the preset so a
  // second tap reopens the existing account instead of creating a duplicate.
  if (haystack.includes("stock.bulbulhub.com") || haystack.includes("stock studio")) return "stock-studio";
  if (haystack.includes("adobe")) return "adobe-stock";
  if (haystack.includes("dreamstime")) return "dreamstime";
  if (haystack.includes("github")) return "github";
  if (provider.id === "muse" || haystack.includes("muse")) return "muse";
  return null;
}

export function renderAiBrandSvg(brandKey: string, extraClass = ""): string {
  const cls = `ph-brand-badge ph-brand-${escapeHtml(brandKey)} ${escapeHtml(extraClass)}`.trim();
  switch (brandKey) {
    case "muse":
      return `<span class="${cls}" aria-hidden="true"><img src="/logos/muse.png" alt="Muse" class="ph-brand-img" draggable="false" /></span>`;
    case "chatgpt":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M12 3.2a4.6 4.6 0 0 1 4.4 3.2A4.6 4.6 0 0 1 20.3 12a4.6 4.6 0 0 1-3.9 5.6A4.6 4.6 0 0 1 12 20.8a4.6 4.6 0 0 1-4.4-3.2A4.6 4.6 0 0 1 3.7 12a4.6 4.6 0 0 1 3.9-5.6A4.6 4.6 0 0 1 12 3.2z"/></svg></span>`;
    case "claude":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/><line x1="18.4" y1="5.6" x2="5.6" y2="18.4"/></svg></span>`;
    case "gemini":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10z"/></svg></span>`;
    case "deepseek":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14c1.5-4.5 5-7 9-7 3.5 0 6 2 7 5-2 4-5.5 6-10 6-2.5 0-4.6-.8-6-2z"/><circle cx="15.5" cy="11.5" r="1.2" fill="currentColor" stroke="none"/></svg></span>`;
    case "grok":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="12" r="7.5"/><line x1="6" y1="18" x2="18.5" y2="5.5"/></svg></span>`;
    case "manus":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V7l5 6 3-4 3 4 5-6v11"/></svg></span>`;
    case "perplexity":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M5 7l7 5 7-5"/><path d="M5 17l7-5 7 5"/><rect x="5" y="7" width="14" height="10" rx="1"/></svg></span>`;
    case "copilot":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a7 7 0 0 1 7 7c0 2.4-1.2 4.2-3 5.4V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-3.6C6.2 14.2 5 12.4 5 10a7 7 0 0 1 7-7z"/><path d="M9 21h6"/></svg></span>`;
    case "kimi":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5v14"/><path d="M17 5l-7 7 7 7"/></svg></span>`;
    case "adobe-stock":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M9.2 3h5.6L21 21h-4.4l-1.5-4.2H9L7.5 21H3L9.2 3zm2.8 5.2L10 14h4.1L12 8.2z"/></svg></span>`;
    case "dreamstime":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></span>`;
    case "github":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 3a9 9 0 0 0-2.8 17.6c.4.1.6-.2.6-.4v-1.5c-2.5.5-3-1.2-3-1.2-.4-1-1-1.3-1-1.3-.8-.6.1-.6.1-.6.9.1 1.4.9 1.4.9.8 1.4 2.1 1 2.6.7.1-.6.3-1 .6-1.2-2-.2-4.1-1-4.1-4.4 0-1 .3-1.8.9-2.4-.1-.2-.4-1.1.1-2.4 0 0 .7-.2 2.4.9a8.3 8.3 0 0 1 4.4 0c1.7-1.1 2.4-.9 2.4-.9.5 1.3.2 2.2.1 2.4.6.6.9 1.4.9 2.4 0 3.4-2.1 4.2-4.1 4.4.3.3.6.9.6 1.7v2.6c0 .2.2.5.6.4A9 9 0 0 0 12 3z"/></svg></span>`;
    case "stock-studio":
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-8"/><path d="M21 20H3"/></svg></span>`;
    default:
      return `<span class="ph-brand-badge ph-brand-custom ${escapeHtml(extraClass)}" aria-hidden="true">${escapeHtml(brandKey.slice(0, 1).toUpperCase())}</span>`;
  }
}

export function renderProviderBrandBadge(provider: ProviderInfo, extraClass = ""): string | null {
  const key = detectAiBrandKey(provider);
  if (!key) return null;
  return renderAiBrandSvg(key, extraClass);
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

export const ICON_PH_HOME = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/></svg>`;
export const ICON_PH_ACCOUNTS = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9.5" cy="10.5" r="2.2"/><path d="M6.2 16.5c.8-1.7 2-2.5 3.3-2.5s2.5.8 3.3 2.5"/><line x1="15" y1="9.5" x2="18.5" y2="9.5"/><line x1="15" y1="13.5" x2="18.5" y2="13.5"/></svg>`;
export const ICON_PH_BROADCAST = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M5.2 5.2a9.5 9.5 0 0 0 0 13.6"/><path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/></svg>`;
export const ICON_PH_COMPARE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="8" height="16" rx="2"/><rect x="13" y="4" width="8" height="16" rx="2"/></svg>`;
export const ICON_PH_LOCK = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg>`;
const ICON_PH_PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const ICON_PH_SPARK = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`;
const ICON_PH_THEME = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const ICON_PH_COPY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_PH_EXTERNAL = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

// ---------------------------------------------------------------------------
// Shared Category Filter Bar (usable in Accounts tab too)
// ---------------------------------------------------------------------------

export function renderCategoryFilterBar(
  state: ManagerSnapshot,
  selected: PrimeCategory,
  scope: "home" | "accounts"
): string {
  const counts = new Map<PrimeCategory, number>();
  counts.set("all", state.accounts.length);
  for (const acc of state.accounts) {
    const cat = getAccountCategory(acc.providerId, acc.uuid);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return `
    <div class="ph-cat-bar" role="tablist" aria-label="Account Categories">
      ${PRIME_CATEGORIES.map((c) => {
        const cnt = counts.get(c.id) ?? 0;
        const active = selected === c.id;
        return `<button class="ph-cat-pill ${active ? "active" : ""}" data-ph-cat-scope="${scope}" data-ph-cat="${c.id}" type="button" role="tab" aria-selected="${active ? "true" : "false"}">${escapeHtml(c.label)}<span class="ph-cat-count">${cnt}</span></button>`;
      }).join("")}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 1. HOME HUB VIEW (Mobile + Desktop)
// ---------------------------------------------------------------------------

function countConnectedAccounts(state: ManagerSnapshot): number {
  return state.accounts.filter((a) => a.authState === "authenticated").length;
}

function countActivePlatforms(state: ManagerSnapshot): number {
  const ids = new Set<string>();
  for (const acc of state.accounts) {
    ids.add(acc.providerId);
  }
  return ids.size;
}

function formatCategoryLabel(cat: Exclude<PrimeCategory, "all">): string {
  return cat.charAt(0).toUpperCase() + cat.slice(1);
}

// --- Amar account meta / recency / workspace (defensive against shape drift) ---

interface AmarMetaView {
  tagText: string;
  noteText: string;
  hiddenLabel: string; // "" when visible, otherwise Done/Snoozed label
}

function amarMetaView(providerId: string, uuid: string): AmarMetaView {
  const view: AmarMetaView = { tagText: "", noteText: "", hiddenLabel: "" };
  try {
    const meta = getAmarAccountMeta(providerId, uuid) as unknown as
      | Record<string, unknown>
      | null
      | undefined;
    if (!meta || typeof meta !== "object") return view;
    const tagRaw = meta.tag ?? meta.tags;
    view.tagText = Array.isArray(tagRaw)
      ? tagRaw.map((x) => String(x)).filter(Boolean).join(", ")
      : typeof tagRaw === "string"
        ? tagRaw
        : "";
    view.noteText = typeof meta.note === "string" ? meta.note : "";
    const now = Date.now();
    const doneUntil = Number(meta.doneUntilMs ?? meta.doneUntil ?? 0);
    const snoozeUntil = Number(meta.snoozeUntilMs ?? meta.snoozeUntil ?? 0);
    if (doneUntil > now) view.hiddenLabel = hubT("Done", "সম্পন্ন");
    else if (snoozeUntil > now) view.hiddenLabel = hubT("Snoozed", "পরে দেখব");
  } catch {
    // Amar meta unavailable: account stays fully visible.
  }
  return view;
}

function activeWorkspaceId(): string {
  try {
    return String(getAmarActiveWorkspace() || "all");
  } catch {
    return "all";
  }
}

function workspaceLabel(id: string): string {
  try {
    const match = getAmarWorkspaces().find((w) => w.id === id);
    if (match?.name) return match.name;
  } catch {
    // fall back to the raw id
  }
  return id;
}

function accountInWorkspace(providerId: string, uuid: string): boolean {
  try {
    return accountInActiveWorkspace(providerId, uuid);
  } catch {
    return true;
  }
}

function recentAccounts(state: ManagerSnapshot, limit: number): AccountRecord[] {
  const out: AccountRecord[] = [];
  const seen = new Set<string>();
  try {
    const raw = getAmarRecentAccountKeys(limit) as unknown;
    const entries: unknown[] = Array.isArray(raw) ? raw : [];
    for (const entry of entries) {
      let providerId = "";
      let uuid = "";
      if (typeof entry === "string") {
        const idx = entry.indexOf(":");
        if (idx <= 0) continue;
        providerId = entry.slice(0, idx);
        uuid = entry.slice(idx + 1);
      } else if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        providerId = String(obj.providerId ?? obj.provider ?? "");
        uuid = String(obj.uuid ?? obj.accountUuid ?? "");
        if ((!providerId || !uuid) && typeof obj.key === "string") {
          const idx = obj.key.indexOf(":");
          if (idx > 0) {
            providerId = obj.key.slice(0, idx);
            uuid = obj.key.slice(idx + 1);
          }
        }
      }
      if (!providerId || !uuid) continue;
      const key = accountTagKey(providerId, uuid);
      if (seen.has(key)) continue;
      const acc = state.accounts.find((a) => a.providerId === providerId && a.uuid === uuid);
      if (!acc) continue;
      seen.add(key);
      out.push(acc);
      if (out.length >= limit) break;
    }
  } catch {
    return [];
  }
  return out;
}

function accountMatchesSearch(
  acc: AccountRecord,
  providerMap: Map<string, ProviderInfo>,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const prov = providerMap.get(acc.providerId);
  const meta = amarMetaView(acc.providerId, acc.uuid);
  const haystack = [
    acc.alias,
    acc.providerId,
    prov?.name ?? "",
    prov?.shortName ?? "",
    formatCategoryLabel(getAccountCategory(acc.providerId, acc.uuid)),
    meta.tagText,
    meta.noteText,
  ]
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((part) => haystack.includes(part));
}

/**
 * Apply the Amar profile, then (when enabled) redact secrets before the
 * prompt is copied or sent. The input box keeps the user's original text.
 */
function prepareOutboundPrompt(raw: string, showToast: ((text: string) => void) | null): string {
  let prompt = applyAmarProfile(raw.trim());
  try {
    if (prompt && isAmarRedactionEnabled()) {
      const result = redactAmarSecrets(prompt);
      if (result && typeof result.text === "string") {
        prompt = result.text;
        if (result.count > 0 && showToast) {
          showToast(
            hubT(
              `Redacted ${result.count} secret(s) before sending`,
              `পাঠানোর আগে ${result.count}টি গোপন তথ্য লুকানো হয়েছে`
            )
          );
        }
      }
    }
  } catch {
    // Redaction must never block sending the user's own prompt.
  }
  return prompt;
}

function renderHubAccountCard(
  state: ManagerSnapshot,
  acc: AccountRecord,
  providerMap: Map<string, ProviderInfo>,
  isNative: boolean
): string {
  const prov = providerMap.get(acc.providerId);
  const provName = prov?.shortName || prov?.name || acc.providerId;
  const brandKey = prov ? detectAiBrandKey(prov) : null;
  const badgeHtml = brandKey
    ? renderAiBrandSvg(brandKey, "ph-card-brand")
    : `<span class="ph-brand-badge ph-brand-custom ph-card-brand">${escapeHtml(provName.slice(0, 1).toUpperCase())}</span>`;
  const cat = getAccountCategory(acc.providerId, acc.uuid);
  const isConnected = acc.authState === "authenticated";
  const isActive =
    state.activeAccount?.providerId === acc.providerId && state.activeAccount?.uuid === acc.uuid;
  const quotaPct = typeof acc.quotaPercent === "number" ? Math.min(100, Math.max(0, acc.quotaPercent)) : null;
  const meta = amarMetaView(acc.providerId, acc.uuid);

  return `
    <div class="ph-account-card ${isActive ? "is-active" : ""} ${meta.hiddenLabel ? "is-dimmed" : ""}" data-ph-open-provider="${escapeHtml(acc.providerId)}" data-ph-open-uuid="${escapeHtml(acc.uuid)}" role="button" tabindex="0">
      <div class="ph-account-avatar-wrap">
        ${badgeHtml}
        <span class="ph-status-dot ${isConnected ? "online" : "idle"}" title="${isConnected ? "Connected" : "Sign in needed"}"></span>
      </div>
      <div class="ph-account-main">
        <div class="ph-account-top">
          <span class="ph-account-name">${escapeHtml(acc.alias)}</span>
          ${isActive ? `<span class="ph-live-chip">Current</span>` : ""}
          ${meta.hiddenLabel ? `<span class="ph-hidden-chip">${escapeHtml(meta.hiddenLabel)}</span>` : ""}
        </div>
        <div class="ph-account-meta">
          <span class="ph-provider-pill">${escapeHtml(provName)}</span>
          <button class="ph-tag-pill ph-tag-${cat}" data-ph-cycle-tag-provider="${escapeHtml(acc.providerId)}" data-ph-cycle-tag-uuid="${escapeHtml(acc.uuid)}" title="Tap to switch category" type="button">${escapeHtml(formatCategoryLabel(cat))}</button>
          <span class="ph-mode-text">${isNative ? "Native" : "Isolated"}</span>
        </div>
        <div class="ph-account-status-row">
          <span class="ph-conn-text ${isConnected ? "is-ok" : ""}">
            ${isConnected ? "Connected · Session saved" : "Open to sign in"}
          </span>
          ${
            quotaPct !== null
              ? `<span class="ph-quota-inline"><span class="ph-quota-bar"><span class="ph-quota-fill" style="width:${quotaPct}%"></span></span><span>${quotaPct}%</span></span>`
              : ""
          }
        </div>
        ${
          meta.tagText || meta.noteText
            ? `<div class="ph-account-note">${meta.tagText ? `<span class="ph-meta-tag">#${escapeHtml(meta.tagText)}</span>` : ""}${meta.noteText ? `<span>${escapeHtml(meta.noteText)}</span>` : ""}</div>`
            : ""
        }
      </div>
      <button class="ph-fav-btn ${isAmarFavorite(acc.providerId, acc.uuid) ? "is-fav" : ""}" data-ph-fav-provider="${escapeHtml(acc.providerId)}" data-ph-fav-uuid="${escapeHtml(acc.uuid)}" title="Favorite" type="button" aria-label="Toggle favorite">${isAmarFavorite(acc.providerId, acc.uuid) ? "★" : "☆"}</button>
      <span class="ph-account-chevron" aria-hidden="true">›</span>
    </div>
  `;
}

export function renderPrimeHomeView(
  state: ManagerSnapshot,
  variant: "mobile" | "desktop",
  isNativeFn: (acc: AccountRecord) => boolean
): string {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  const totalAccounts = state.accounts.length;
  const connected = countConnectedAccounts(state);
  const platforms = countActivePlatforms(state);
  const pinEnabled = isPrivacyPinEnabled();

  const workspaceId = activeWorkspaceId();
  const workspaceFiltered = workspaceId !== "all";
  const searching = homeSearchQuery.trim().length > 0;
  const inScope = (acc: AccountRecord): boolean => {
    if (activeHomeCategory !== "all" && getAccountCategory(acc.providerId, acc.uuid) !== activeHomeCategory) {
      return false;
    }
    if (workspaceFiltered && !accountInWorkspace(acc.providerId, acc.uuid)) return false;
    if (searching && !accountMatchesSearch(acc, providerMap, homeSearchQuery)) return false;
    return true;
  };
  const scopedAccounts = state.accounts.filter(inScope);
  const hiddenCount = scopedAccounts.filter(
    (acc) => amarMetaView(acc.providerId, acc.uuid).hiddenLabel
  ).length;
  // Done/snoozed accounts stay out of the main grid unless the user asks to
  // see them, or is explicitly searching (then they show dimmed).
  const filteredAccounts =
    homeShowHidden || searching
      ? scopedAccounts
      : scopedAccounts.filter((acc) => !amarMetaView(acc.providerId, acc.uuid).hiddenLabel);

  const recents = recentAccounts(state, 6);
  const continueAccount = recents[0] ?? null;
  const recentRow = recents.slice(1, 6);

  const presetCounts = new Map<string, number>();
  for (const acc of state.accounts) {
    const prov = providerMap.get(acc.providerId);
    const key = prov ? detectAiBrandKey(prov) : acc.providerId;
    if (key) {
      presetCounts.set(key, (presetCounts.get(key) ?? 0) + 1);
    }
  }

  return `
    <div class="ph-root ph-home-view ph-variant-${variant}">
      ${
        variant === "mobile"
          ? `
        <header class="ph-mobile-topbar">
          <div class="ph-brand-lockup">
            <img src="/museprime-logo-rounded.png" alt="Munajat AI Hub" class="ph-app-mark" draggable="false" />
            <div>
              <div class="ph-app-title">${APP_NAME}</div>
              <div class="ph-app-subtitle">${APP_NAME_VERSION} · All AI accounts, one workspace</div>
            </div>
          </div>
          <div class="ph-topbar-actions">
            <span class="ph-unlimited-badge">∞ Unlimited</span>
            <button class="ph-icon-btn ${pinEnabled ? "is-armed" : ""}" data-ph-action="lock" title="${pinEnabled ? "Lock workspace" : "Set Privacy PIN"}" type="button">${ICON_PH_LOCK}</button>
          </div>
        </header>
      `
          : `
        <header class="ph-desktop-header">
          <div class="ph-brand-lockup">
            <img src="/museprime-logo-rounded.png" alt="Munajat AI Hub" class="ph-app-mark" draggable="false" />
            <div>
              <h1 class="ph-desktop-title">${APP_NAME}</h1>
              <p class="ph-desktop-sub"><b>${APP_NAME_VERSION}</b> · Unlimited isolated AI accounts · Muse, ChatGPT, Gemini, Claude, DeepSeek, Grok &amp; Manus</p>
            </div>
          </div>
          <div class="ph-topbar-actions">
            <span class="ph-unlimited-badge">∞ Unlimited · Free</span>
            <button class="ph-btn ph-btn-ghost" data-ph-action="lock" type="button">${ICON_PH_LOCK}<span>${pinEnabled ? "Lock Now" : "Privacy Lock"}</span></button>
            <button class="ph-btn ph-btn-primary" data-ph-action="add-account" type="button">${ICON_PH_PLUS}<span>${hubT("Add Account", "অ্যাকাউন্ট যোগ করুন")}</span></button>
          </div>
        </header>
      `
      }

      <div class="ph-scroll mobile-im-scroll">
        ${getAmarHomePicture() ? `<img class="ph-home-picture" src="${getAmarHomePicture()}" alt="Home picture" />` : ""}
        <section class="ph-hero-card">
          <div class="ph-hero-head">
            <div>
              <div class="ph-hero-title">${hubT("Your AI Workspace", "আপনার AI ওয়ার্কস্পেস")}</div>
              <div class="ph-hero-sub">Tap any account to jump straight into its isolated session.</div>
            </div>
            <button class="ph-hero-add-btn" data-ph-action="toggle-quick-add" type="button">
              ${ICON_PH_PLUS}<span>Add AI</span>
            </button>
          </div>
          <div class="ph-metrics-grid">
            <div class="ph-metric">
              <div class="ph-metric-val">${totalAccounts}<span class="ph-metric-inf">/∞</span></div>
              <div class="ph-metric-label">Accounts</div>
            </div>
            <div class="ph-metric">
              <div class="ph-metric-val is-ok">${connected}</div>
              <div class="ph-metric-label">Connected</div>
            </div>
            <div class="ph-metric">
              <div class="ph-metric-val">${platforms}</div>
              <div class="ph-metric-label">Platforms</div>
            </div>
            <button class="ph-metric ph-metric-btn" data-ph-action="lock" type="button">
              <div class="ph-metric-val ${pinEnabled ? "is-ok" : ""}">${pinEnabled ? "On" : "Off"}</div>
              <div class="ph-metric-label">PIN Lock</div>
            </button>
          </div>
        </section>

        ${
          continueAccount
            ? `
        <section class="ph-section ph-continue-section">
          <div class="ph-section-head">
            <span class="ph-section-title">${hubT("Continue", "যেখানে ছিলেন")}</span>
          </div>
          <div class="ph-accounts-grid">
            ${renderHubAccountCard(state, continueAccount, providerMap, isNativeFn(continueAccount))}
          </div>
          ${
            recentRow.length > 0
              ? `
          <div class="ph-recent-row" aria-label="${escapeHtml(hubT("Recent accounts", "সাম্প্রতিক অ্যাকাউন্ট"))}">
            <span class="ph-recent-label">${hubT("Recent", "সাম্প্রতিক")}</span>
            ${recentRow
              .map((acc) => {
                const prov = providerMap.get(acc.providerId);
                const brandKey = prov ? detectAiBrandKey(prov) : null;
                return `
                  <button class="ph-recent-chip" data-ph-open-provider="${escapeHtml(acc.providerId)}" data-ph-open-uuid="${escapeHtml(acc.uuid)}" type="button" title="${escapeHtml(prov?.shortName || prov?.name || acc.providerId)}">
                    ${brandKey ? renderAiBrandSvg(brandKey, "ph-chip-icon") : `<span class="ph-brand-badge ph-brand-custom ph-chip-icon">${escapeHtml((prov?.shortName || "A").slice(0, 1).toUpperCase())}</span>`}
                    <span class="ph-chip-name">${escapeHtml(acc.alias)}</span>
                  </button>`;
              })
              .join("")}
          </div>`
              : ""
          }
        </section>`
            : ""
        }

        ${
          quickAddPickerOpen
            ? `
          <section class="ph-quickadd-drawer">
            <div class="ph-section-head">
              <span class="ph-section-title">Choose an AI platform to launch or add</span>
              <button class="ph-link-btn" data-ph-action="custom-site" type="button">+ Custom URL</button>
            </div>
            <div class="ph-preset-grid">
              ${PRIME_AI_PRESETS.map((p) => {
                const cnt = presetCounts.get(p.id) ?? 0;
                return `
                  <button class="ph-preset-card" data-ph-launch-preset="${escapeHtml(p.id)}" type="button">
                    ${renderAiBrandSvg(p.id, "ph-preset-icon")}
                    <div class="ph-preset-text">
                      <div class="ph-preset-name">${escapeHtml(p.name)}</div>
                      <div class="ph-preset-sub">${cnt > 0 ? `${cnt} account${cnt > 1 ? "s" : ""}` : escapeHtml(p.tagline)}</div>
                    </div>
                  </button>
                `;
              }).join("")}
            </div>
          </section>
        `
            : ""
        }

        <section class="ph-section">
          <div class="ph-section-head">
            <span class="ph-section-title">${hubT("Quick Actions", "দ্রুত কাজ")}</span>
            <button class="ph-link-btn" data-ph-action="goto-accounts" type="button">Manage all →</button>
          </div>
          <div class="ph-actions-grid">
            <button class="ph-action-tile" data-ph-action="goto-accounts" type="button">
              <span class="ph-action-icon ph-ic-blue">${ICON_PH_ACCOUNTS}</span>
              <span class="ph-action-label">${hubT("Accounts", "অ্যাকাউন্ট")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="prompts" type="button">
              <span class="ph-action-icon ph-ic-emerald">${ICON_PH_SPARK}</span>
              <span class="ph-action-label">${hubT("Prompts", "প্রম্পট")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="goto-broadcast" type="button">
              <span class="ph-action-icon ph-ic-cyan">${ICON_PH_BROADCAST}</span>
              <span class="ph-action-label">${hubT("Broadcast", "ব্রডকাস্ট")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="goto-compare" type="button">
              <span class="ph-action-icon ph-ic-amber">${ICON_PH_COMPARE}</span>
              <span class="ph-action-label">${hubT("Compare", "তুলনা")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="theme" type="button">
              <span class="ph-action-icon ph-ic-slate">${ICON_PH_THEME}</span>
              <span class="ph-action-label">${hubT("Themes", "থিম")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="amar-tools" type="button">
              <span class="ph-action-icon ph-ic-emerald">${ICON_PH_SPARK}</span>
              <span class="ph-action-label">${hubT("Tools", "টুলস")}</span>
            </button>
            <button class="ph-action-tile" data-ph-action="lock-settings" type="button">
              <span class="ph-action-icon ph-ic-rose">${ICON_PH_LOCK}</span>
              <span class="ph-action-label">Privacy Lock</span>
            </button>
          </div>
        </section>

        <section class="ph-section">
          <div class="ph-section-head">
            <span class="ph-section-title">${hubT("AI Platforms", "AI প্ল্যাটফর্ম ও ওয়ার্ক টাইল")}</span>
            <button class="ph-link-btn" data-ph-action="custom-site" type="button">+ Custom Site</button>
          </div>
          <div class="ph-platforms-strip">
            ${PRIME_AI_PRESETS.map((p) => {
              const cnt = presetCounts.get(p.id) ?? 0;
              return `
                <button class="ph-platform-chip ${cnt > 0 ? "has-accounts" : ""} ${p.kind === "work" ? "is-work-tile" : ""}" data-ph-launch-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.tagline)}" type="button">
                  ${renderAiBrandSvg(p.id, "ph-chip-icon")}
                  <span class="ph-chip-name">${escapeHtml(p.name)}</span>
                  ${cnt > 0 ? `<span class="ph-chip-count">${cnt}</span>` : `<span class="ph-chip-plus">+</span>`}
                </button>
              `;
            }).join("")}
          </div>
        </section>

        ${
          state.accounts.some((acc) => isAmarFavorite(acc.providerId, acc.uuid))
            ? `
        <section class="ph-section">
          <div class="ph-section-head">
            <span class="ph-section-title">★ ${hubT("Favorites", "পছন্দের")}</span>
          </div>
          <div class="ph-accounts-grid">
            ${state.accounts
              .filter((acc) => isAmarFavorite(acc.providerId, acc.uuid))
              .map((acc) => renderHubAccountCard(state, acc, providerMap, isNativeFn(acc)))
              .join("")}
          </div>
        </section>`
            : ""
        }

        <section class="ph-section">
          <div class="ph-section-head">
            <span class="ph-section-title">${hubT("Your Accounts", "আপনার অ্যাকাউন্ট")} (${filteredAccounts.length})</span>
            <button class="ph-pill-cta" data-ph-action="add-account" type="button">${ICON_PH_PLUS}<span>${hubT("Add Account", "অ্যাকাউন্ট যোগ করুন")}</span></button>
          </div>
          ${renderCategoryFilterBar(state, activeHomeCategory, "home")}
          <div class="ph-home-tools">
            <input id="ph-home-search" class="ph-home-search" type="search" autocomplete="off" placeholder="${escapeHtml(hubT("Search accounts by name, platform, tag or note…", "নাম, প্ল্যাটফর্ম, ট্যাগ বা নোট দিয়ে খুঁজুন…"))}" value="${escapeHtml(homeSearchQuery)}" aria-label="${escapeHtml(hubT("Search accounts", "অ্যাকাউন্ট খুঁজুন"))}" />
            ${
              workspaceFiltered
                ? `<button class="ph-workspace-chip" data-ph-action="open-workspace" type="button" title="${escapeHtml(hubT("Workspace filter is on — tap to change or clear", "ওয়ার্কস্পেস ফিল্টার চালু — বদলাতে বা তুলতে ট্যাপ করুন"))}">${hubT("Workspace", "ওয়ার্কস্পেস")}: ${escapeHtml(workspaceLabel(workspaceId))} ✕</button>`
                : ""
            }
            ${
              hiddenCount > 0 && !searching
                ? `<button class="ph-hidden-toggle ${homeShowHidden ? "is-on" : ""}" data-ph-action="toggle-hidden" type="button">${homeShowHidden ? hubT("Hide done/snoozed", "সম্পন্ন/পরে লুকান") : `${hubT("Show hidden", "লুকানো দেখান")} (${hiddenCount})`}</button>`
                : ""
            }
          </div>
          ${
            filteredAccounts.length === 0
              ? `
            <div class="ph-empty-card">
              <div class="ph-empty-title">${searching ? hubT("No accounts match your search", "খোঁজের সাথে কোনো অ্যাকাউন্ট মেলেনি") : workspaceFiltered ? hubT("No accounts in this workspace", "এই ওয়ার্কস্পেসে কোনো অ্যাকাউন্ট নেই") : activeHomeCategory === "all" ? "No AI accounts yet" : `No accounts in ${formatCategoryLabel(activeHomeCategory)}`}</div>
              <div class="ph-empty-sub">${searching ? hubT("Try a different name, platform, tag or note.", "অন্য নাম, প্ল্যাটফর্ম, ট্যাগ বা নোট দিয়ে চেষ্টা করুন।") : workspaceFiltered ? hubT("Tap the workspace chip above to change or clear the filter.", "ফিল্টার বদলাতে বা তুলতে উপরের ওয়ার্কস্পেস চিপে ট্যাপ করুন।") : activeHomeCategory === "all" ? "Tap any AI platform above or click Add Account to create your first isolated workspace." : "Tap any account's tag pill to move it into this category, or switch back to All."}</div>
              <div class="ph-empty-actions">
                ${activeHomeCategory !== "all" ? `<button class="ph-btn ph-btn-ghost" data-ph-cat-scope="home" data-ph-cat="all" type="button">Show All</button>` : ""}
                <button class="ph-btn ph-btn-primary" data-ph-action="add-account" type="button">${ICON_PH_PLUS}<span>Add AI Account</span></button>
              </div>
            </div>
          `
              : `
            <div class="ph-accounts-grid">
              ${filteredAccounts
                .map((acc) => renderHubAccountCard(state, acc, providerMap, isNativeFn(acc)))
                .join("")}
            </div>
          `
          }
        </section>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 2. BROADCAST VIEW (1 Prompt -> Multiple AI Accounts)
// ---------------------------------------------------------------------------

export function renderPrimeBroadcastView(
  state: ManagerSnapshot,
  variant: "mobile" | "desktop",
  isNativeFn: (acc: AccountRecord) => boolean
): string {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  // Auto-select all accounts once if nothing selected yet
  if (broadcastSelectedKeys.size === 0 && state.accounts.length > 0 && broadcastResults.length === 0) {
    for (const acc of state.accounts.slice(0, 6)) {
      broadcastSelectedKeys.add(accountTagKey(acc.providerId, acc.uuid));
    }
  }

  const validKeys = new Set(state.accounts.map((a) => accountTagKey(a.providerId, a.uuid)));
  for (const k of Array.from(broadcastSelectedKeys)) {
    if (!validKeys.has(k)) broadcastSelectedKeys.delete(k);
  }

  const templates = state.promptTemplates ?? [];
  const selectedCount = broadcastSelectedKeys.size;

  return `
    <div class="ph-root ph-broadcast-view ph-variant-${variant}">
      <header class="${variant === "mobile" ? "ph-mobile-topbar" : "ph-desktop-header"}">
        <div>
          <div class="${variant === "mobile" ? "ph-app-title" : "ph-desktop-title"}">Broadcast</div>
          <div class="${variant === "mobile" ? "ph-app-subtitle" : "ph-desktop-sub"}">Send one prompt across multiple AI accounts at once</div>
        </div>
        <div class="ph-topbar-actions">
          <button class="ph-btn ph-btn-ghost" data-ph-broadcast-select="all" type="button">Select All</button>
          <button class="ph-btn ph-btn-ghost" data-ph-broadcast-select="clear" type="button">Clear</button>
        </div>
      </header>

      <div class="ph-scroll mobile-im-scroll">
        <section class="ph-card">
          <div class="ph-section-head">
            <span class="ph-section-title">Target Accounts (${selectedCount} selected)</span>
            <button class="ph-link-btn" data-ph-broadcast-select="connected" type="button">Connected only</button>
          </div>
          ${
            state.accounts.length === 0
              ? `<div class="ph-empty-inline">Add at least one AI account first to start broadcasting. <button class="ph-link-btn" data-ph-action="add-account" type="button">+ Add Account</button></div>`
              : `
            <div class="ph-select-grid">
              ${state.accounts
                .map((acc) => {
                  const key = accountTagKey(acc.providerId, acc.uuid);
                  const checked = broadcastSelectedKeys.has(key);
                  const prov = providerMap.get(acc.providerId);
                  const brandKey = prov ? detectAiBrandKey(prov) : null;
                  const native = isNativeFn(acc);
                  return `
                    <button class="ph-target-chip ${checked ? "is-selected" : ""}" data-ph-broadcast-toggle="${escapeHtml(key)}" type="button">
                      ${brandKey ? renderAiBrandSvg(brandKey, "ph-target-icon") : `<span class="ph-brand-badge ph-brand-custom ph-target-icon">${escapeHtml((prov?.shortName || "A").slice(0, 1))}</span>`}
                      <span class="ph-target-meta">
                        <span class="ph-target-name">${escapeHtml(acc.alias)}</span>
                        <span class="ph-target-sub">${escapeHtml(prov?.shortName || acc.providerId)} · ${native ? "Auto-send" : "Copy & Open"}</span>
                      </span>
                      <span class="ph-check-pill">${checked ? "✓" : ""}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          `
          }
        </section>

        <section class="ph-card">
          <div class="ph-section-head">
            <span class="ph-section-title">Prompt</span>
            <button class="ph-link-btn" data-ph-action="prompts" type="button">Manage Templates</button>
          </div>
          ${
            templates.length > 0
              ? `
            <div class="ph-template-strip">
              ${templates
                .slice(0, 8)
                .map((tpl) => {
                  const enTitles: Record<string, string> = {
                    "总结核心要点": "Summarize Key Points",
                    "中英专业翻译": "Translate Text",
                    "代码审查与优化": "Code Review & Fix",
                    "润色与精简表达": "Polish & Refine",
                  };
                  const enContent: Record<string, string> = {
                    "builtin-sum": "Summarize the key takeaways, important facts, and action items in clear bullet points:\n",
                    "builtin-tr": "Translate the following text naturally and accurately while preserving technical terms:\n",
                    "builtin-code": "Review the following code or error log, identify bugs or bottlenecks, and provide a clean ready-to-run fix:\n",
                    "builtin-polish": "Rewrite and polish the following text to be clearer, sharper, and more professional without changing its meaning:\n",
                  };
                  const label = enTitles[tpl.title] ?? tpl.title;
                  const content = enTitles[tpl.title] && enContent[tpl.id] ? enContent[tpl.id] : tpl.content;
                  return `<button class="ph-tpl-chip" data-ph-broadcast-tpl="${escapeHtml(content)}" type="button">/${escapeHtml(tpl.shortcut)} · ${escapeHtml(label)}</button>`;
                })
                .join("")}
            </div>
          `
              : ""
          }
          <textarea id="ph-broadcast-input" class="ph-textarea" rows="4" placeholder="Write one prompt to send to all selected AI accounts...">${escapeHtml(broadcastPrompt)}</textarea>
          <div class="ph-composer-footer">
            <span class="ph-char-hint">Native accounts send directly · Web accounts copy to clipboard for 1-tap launch</span>
            <button id="ph-broadcast-send-btn" class="ph-btn ph-btn-primary" type="button" ${broadcastRunning || selectedCount === 0 || !broadcastPrompt.trim() ? "disabled" : ""}>
              ${ICON_PH_BROADCAST}<span>${broadcastRunning ? "Broadcasting..." : `Broadcast (${selectedCount})`}</span>
            </button>
          </div>
        </section>

        ${
          broadcastResults.length > 0
            ? `
          <section class="ph-card">
            <div class="ph-section-head">
              <span class="ph-section-title">Delivery Queue (${broadcastResults.length})</span>
              <button class="ph-link-btn" data-ph-copy-text="${escapeHtml(prepareOutboundPrompt(broadcastPrompt, null))}" type="button">${ICON_PH_COPY} Copy Prompt</button>
            </div>
            <div class="ph-result-list">
              ${broadcastResults
                .map(
                  (r) => `
                <div class="ph-result-row is-${r.status}">
                  <div class="ph-result-main">
                    <div class="ph-result-top">
                      <span class="ph-result-name">${escapeHtml(r.alias)}</span>
                      <span class="ph-provider-pill">${escapeHtml(r.providerName)}</span>
                      <span class="ph-status-pill is-${r.status}">${
                        r.status === "sent"
                          ? "Sent ✓"
                          : r.status === "sending"
                            ? "Sending..."
                            : r.status === "opened"
                              ? "Opened ✓"
                              : r.status === "error"
                                ? "Error"
                                : "Ready to paste"
                      }</span>
                    </div>
                    ${
                      r.replyPreview
                        ? `<div class="ph-result-preview">${escapeHtml(r.replyPreview)}</div>`
                        : r.errorText
                          ? `<div class="ph-result-preview is-err">${escapeHtml(r.errorText)}</div>`
                          : `<div class="ph-result-preview">Prompt copied to clipboard — tap Open to paste into this isolated session.</div>`
                    }
                  </div>
                  <button class="ph-btn ph-btn-sm" data-ph-broadcast-open-provider="${escapeHtml(r.providerId)}" data-ph-broadcast-open-uuid="${escapeHtml(r.uuid)}" type="button">
                    ${ICON_PH_EXTERNAL}<span>Open</span>
                  </button>
                </div>
              `
                )
                .join("")}
            </div>
          </section>
        `
            : ""
        }

        ${
          broadcastHistory.length > 0
            ? `
          <section class="ph-card">
            <div class="ph-section-head">
              <span class="ph-section-title">Recent Broadcasts</span>
              <button class="ph-link-btn" data-ph-broadcast-clear-history="1" type="button">Clear</button>
            </div>
            <div class="ph-history-list">
              ${broadcastHistory
                .map(
                  (item) => `
                <div class="ph-history-row">
                  <div class="ph-history-body">
                    <div class="ph-history-prompt">${escapeHtml(item.prompt)}</div>
                    <div class="ph-history-meta">${item.targetCount} accounts · ${escapeHtml(item.targetNames.slice(0, 3).join(", "))}${item.targetNames.length > 3 ? ` +${item.targetNames.length - 3}` : ""}</div>
                  </div>
                  <button class="ph-btn ph-btn-sm ph-btn-ghost" data-ph-broadcast-reuse="${escapeHtml(item.prompt)}" type="button">Reuse</button>
                </div>
              `
                )
                .join("")}
            </div>
          </section>
        `
            : ""
        }
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 3. SIDE-BY-SIDE COMPARE VIEW
// ---------------------------------------------------------------------------

export function renderPrimeCompareView(
  state: ManagerSnapshot,
  variant: "mobile" | "desktop",
  isNativeFn: (acc: AccountRecord) => boolean
): string {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  if (compareSelectedKeys.size === 0 && state.accounts.length > 0) {
    for (const acc of state.accounts.slice(0, 2)) {
      compareSelectedKeys.add(accountTagKey(acc.providerId, acc.uuid));
    }
  }
  const validKeys = new Set(state.accounts.map((a) => accountTagKey(a.providerId, a.uuid)));
  for (const k of Array.from(compareSelectedKeys)) {
    if (!validKeys.has(k)) compareSelectedKeys.delete(k);
  }

  const selectedCount = compareSelectedKeys.size;
  if (compareColumns.length > 0 && !compareColumns.some((c) => c.key === compareMobileActiveKey)) {
    compareMobileActiveKey = compareColumns[0].key;
  }

  return `
    <div class="ph-root ph-compare-view ph-variant-${variant}">
      <header class="${variant === "mobile" ? "ph-mobile-topbar" : "ph-desktop-header"}">
        <div>
          <div class="${variant === "mobile" ? "ph-app-title" : "ph-desktop-title"}">Compare AI Answers</div>
          <div class="${variant === "mobile" ? "ph-app-subtitle" : "ph-desktop-sub"}">Run one prompt across 2–4 AI accounts and compare side by side</div>
        </div>
      </header>

      <div class="ph-scroll mobile-im-scroll">
        <section class="ph-card">
          <div class="ph-section-head">
            <span class="ph-section-title">Select 2–4 Accounts to Compare (${selectedCount}/4)</span>
          </div>
          ${
            state.accounts.length < 1
              ? `<div class="ph-empty-inline">Add AI accounts first to compare responses side by side.</div>`
              : `
            <div class="ph-select-grid">
              ${state.accounts
                .map((acc) => {
                  const key = accountTagKey(acc.providerId, acc.uuid);
                  const checked = compareSelectedKeys.has(key);
                  const prov = providerMap.get(acc.providerId);
                  const brandKey = prov ? detectAiBrandKey(prov) : null;
                  const native = isNativeFn(acc);
                  return `
                    <button class="ph-target-chip ${checked ? "is-selected" : ""}" data-ph-compare-toggle="${escapeHtml(key)}" type="button">
                      ${brandKey ? renderAiBrandSvg(brandKey, "ph-target-icon") : `<span class="ph-brand-badge ph-brand-custom ph-target-icon">${escapeHtml((prov?.shortName || "A").slice(0, 1))}</span>`}
                      <span class="ph-target-meta">
                        <span class="ph-target-name">${escapeHtml(acc.alias)}</span>
                        <span class="ph-target-sub">${escapeHtml(prov?.shortName || acc.providerId)} · ${native ? "Live reply" : "Web capture"}</span>
                      </span>
                      <span class="ph-check-pill">${checked ? "✓" : ""}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          `
          }
        </section>

        <section class="ph-card">
          <textarea id="ph-compare-input" class="ph-textarea" rows="3" placeholder="Ask a question to compare answers side by side (e.g. Write a viral hook for my new app)...">${escapeHtml(comparePrompt)}</textarea>
          <div class="ph-composer-footer">
            <span class="ph-char-hint">Save the best side-by-side comparison straight to Notes</span>
            <div class="ph-footer-btns">
              ${
                compareColumns.some((c) => c.responseText.trim().length > 0)
                  ? `<button id="ph-compare-save-note-btn" class="ph-btn ph-btn-ghost" type="button">Save to Notes</button>`
                  : ""
              }
              <button id="ph-compare-run-btn" class="ph-btn ph-btn-primary" type="button" ${compareRunning || selectedCount === 0 || !comparePrompt.trim() ? "disabled" : ""}>
                ${ICON_PH_COMPARE}<span>${compareRunning ? "Comparing..." : `Compare (${selectedCount})`}</span>
              </button>
            </div>
          </div>
        </section>

        ${
          compareColumns.length > 0
            ? `
          ${
            variant === "mobile" && compareColumns.length > 1
              ? `
            <div class="ph-compare-mob-tabs">
              ${compareColumns
                .map(
                  (col) =>
                    `<button class="ph-cat-pill ${compareMobileActiveKey === col.key ? "active" : ""}" data-ph-compare-mob-tab="${escapeHtml(col.key)}" type="button">${escapeHtml(col.alias)}</button>`
                )
                .join("")}
            </div>
          `
              : ""
          }
          <div class="ph-compare-grid cols-${Math.min(4, Math.max(1, compareColumns.length))}">
            ${compareColumns
              .map((col) => {
                const hiddenMobile =
                  variant === "mobile" && compareColumns.length > 1 && compareMobileActiveKey !== col.key;
                const words = col.responseText.trim()
                  ? col.responseText.trim().split(/\s+/).length
                  : 0;
                return `
                  <article class="ph-compare-col ${hiddenMobile ? "is-mob-hidden" : ""}">
                    <header class="ph-compare-col-head">
                      <div>
                        <div class="ph-compare-col-title">${escapeHtml(col.alias)}</div>
                        <div class="ph-compare-col-sub">${escapeHtml(col.providerName)}${col.elapsedMs ? ` · ${(col.elapsedMs / 1000).toFixed(1)}s` : ""}${words > 0 ? ` · ${words} words` : ""}</div>
                      </div>
                      <div class="ph-compare-col-actions">
                        ${
                          col.responseText.trim()
                            ? `<button class="ph-btn ph-btn-sm ph-btn-ghost" data-ph-copy-text="${escapeHtml(col.responseText)}" type="button">${ICON_PH_COPY}</button>`
                            : ""
                        }
                        <button class="ph-btn ph-btn-sm" data-ph-open-provider="${escapeHtml(col.providerId)}" data-ph-open-uuid="${escapeHtml(col.uuid)}" type="button">${ICON_PH_EXTERNAL}<span>Open</span></button>
                      </div>
                    </header>
                    <div class="ph-compare-col-body">
                      ${
                        col.status === "running"
                          ? `<div class="ph-compare-loading">Waiting for ${escapeHtml(col.alias)} response...</div>`
                          : col.status === "error"
                            ? `<div class="ph-compare-err">${escapeHtml(col.errorText || "Failed to fetch response")}</div>`
                            : col.mode === "web"
                              ? `
                                <div class="ph-compare-web-hint">Prompt copied! Tap <strong>Open</strong> to run it in ${escapeHtml(col.providerName)}, then paste its reply below to compare &amp; save:</div>
                                <textarea class="ph-compare-paste" data-ph-compare-paste="${escapeHtml(col.key)}" rows="6" placeholder="Paste ${escapeHtml(col.alias)}'s answer here...">${escapeHtml(col.responseText)}</textarea>
                              `
                              : `<div class="ph-compare-answer">${escapeHtml(col.responseText || "No response yet.")}</div>`
                      }
                    </div>
                  </article>
                `;
              })
              .join("")}
          </div>
        `
            : ""
        }
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 4. PRIVACY PIN LOCK OVERLAY & SETUP MODAL
// ---------------------------------------------------------------------------

export function renderPrivacyLockOverlay(): string {
  if (!isPrivacyLocked()) return "";
  const dots = [0, 1, 2, 3]
    .map((i) => `<span class="ph-pin-dot ${i < privacyPinEntry.length ? "filled" : ""}"></span>`)
    .join("");
  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];
  return `
    <div class="ph-lock-overlay" role="dialog" aria-modal="true" aria-label="Munajat AI Hub Privacy Lock">
      <div class="ph-lock-card">
        <img src="/museprime-logo-rounded.png" alt="Munajat AI Hub" class="ph-lock-logo" draggable="false" />
        <h2 class="ph-lock-title">${APP_NAME} Locked</h2>
        <p class="ph-lock-sub">Enter your 4-digit PIN to unlock your AI sessions</p>
        ${isAmarBiometricEnabled() ? `<button class="ph-btn ph-btn-primary ph-biometric-btn" data-ph-biometric="1" type="button">Use fingerprint</button>` : ""}
        <div class="ph-pin-dots">${dots}</div>
        ${privacyPinError ? `<div class="ph-pin-err">${escapeHtml(privacyPinError)}</div>` : `<div class="ph-pin-err-spacer"></div>`}
        <div class="ph-keypad">
          ${digits
            .map((d) => {
              if (!d) return `<span class="ph-key-empty"></span>`;
              if (d === "⌫") {
                return `<button class="ph-key-btn ph-key-del" data-ph-pin-key="back" type="button" aria-label="Backspace">⌫</button>`;
              }
              return `<button class="ph-key-btn" data-ph-pin-key="${d}" type="button">${d}</button>`;
            })
            .join("")}
        </div>
      </div>
    </div>
  `;
}

export function renderPrivacyPinModal(): string {
  if (!privacyModalOpen) return "";
  const isDisable = privacyModalMode === "disable";
  return `
    <div class="ph-modal-backdrop" data-ph-pin-modal-close="1" role="dialog" aria-modal="true" aria-label="Privacy Lock Settings">
      <div class="ph-modal-card" data-ph-modal-stop="1">
        <div class="ph-modal-head">
          <div class="ph-modal-title">${ICON_PH_LOCK}<span>${isDisable ? "Privacy PIN Lock Active" : "Set 4-Digit Privacy Lock"}</span></div>
          <button class="ph-icon-btn" data-ph-pin-modal-close="1" type="button" aria-label="Close">✕</button>
        </div>
        <p class="ph-modal-sub">${
          isDisable
            ? "Your isolated AI sessions are protected by a local 4-digit PIN on launch."
            : "Protect all your logged-in Muse, ChatGPT, Gemini, Claude & DeepSeek sessions with a local 4-digit PIN."
        }</p>
        ${
          isDisable
            ? `
          <div class="ph-modal-field">
            <label class="ph-label" for="ph-pin-cur-input">Enter current 4-digit PIN to remove lock</label>
            <input id="ph-pin-cur-input" class="ph-input" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" placeholder="••••" value="${escapeHtml(privacyDraftPin)}" />
          </div>
          ${privacyModalError ? `<div class="ph-pin-err">${escapeHtml(privacyModalError)}</div>` : ""}
          <div class="ph-modal-actions">
            <button id="ph-pin-lock-now-btn" class="ph-btn ph-btn-ghost" type="button">Lock Now</button>
            <button id="ph-pin-remove-btn" class="ph-btn ph-btn-danger" type="button">Disable PIN</button>
          </div>
        `
            : `
          <div class="ph-modal-field">
            <label class="ph-label" for="ph-pin-new-input">New 4-digit PIN</label>
            <input id="ph-pin-new-input" class="ph-input" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" placeholder="••••" value="${escapeHtml(privacyDraftPin)}" />
          </div>
          <div class="ph-modal-field">
            <label class="ph-label" for="ph-pin-confirm-input">Confirm 4-digit PIN</label>
            <input id="ph-pin-confirm-input" class="ph-input" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" placeholder="••••" value="${escapeHtml(privacyDraftConfirm)}" />
          </div>
          ${privacyModalError ? `<div class="ph-pin-err">${escapeHtml(privacyModalError)}</div>` : ""}
          <div class="ph-modal-actions">
            <button class="ph-btn ph-btn-ghost" data-ph-pin-modal-close="1" type="button">Cancel</button>
            <button id="ph-pin-save-btn" class="ph-btn ph-btn-primary" type="button">Enable PIN Lock</button>
          </div>
        `
        }
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// EVENT BINDINGS
// ---------------------------------------------------------------------------

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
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

export function bindPrimeHubEvents(state: ManagerSnapshot, cb: PrimeHubCallbacks): void {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));

  // Category filter buttons
  document.querySelectorAll<HTMLElement>("[data-ph-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.phCat as PrimeCategory | undefined;
      const scope = btn.dataset.phCatScope;
      if (!cat) return;
      if (scope === "home") activeHomeCategory = cat;
      else activeAccountsCategory = cat;
      cb.rerender();
    });
  });

  // Cycle category tag on an account card
  document.querySelectorAll<HTMLElement>("[data-ph-cycle-tag-provider]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const pid = btn.dataset.phCycleTagProvider;
      const uuid = btn.dataset.phCycleTagUuid;
      if (!pid || !uuid) return;
      const next = cycleAccountCategory(pid, uuid);
      cb.showToast(`Category set to ${formatCategoryLabel(next)}`);
      cb.rerender();
    });
  });

  // Home account search (alias / provider / tag / note)
  const homeSearchEl = document.querySelector<HTMLInputElement>("#ph-home-search");
  homeSearchEl?.addEventListener("input", () => {
    homeSearchQuery = homeSearchEl.value;
    const caret = homeSearchEl.selectionStart;
    cb.rerender();
    const next = document.querySelector<HTMLInputElement>("#ph-home-search");
    if (next) {
      next.focus({ preventScroll: true });
      try {
        next.setSelectionRange(caret, caret);
      } catch {
        // search inputs may not support selection in some webviews
      }
    }
  });

  // Open account card (hub grid, Continue, Recent, Compare column)
  document.querySelectorAll<HTMLElement>("[data-ph-open-provider]").forEach((el) => {
    el.addEventListener("click", () => {
      const pid = el.dataset.phOpenProvider;
      const uuid = el.dataset.phOpenUuid;
      if (!pid || !uuid) return;
      try {
        trackAmarAccountUse(pid, uuid, "open");
      } catch {
        // usage tracking must never block opening the account
      }
      void cb.openAccount(pid, uuid);
    });
  });

  // Favorite star toggle
  document.querySelectorAll<HTMLElement>("[data-ph-fav-provider]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const pid = btn.dataset.phFavProvider;
      const uuid = btn.dataset.phFavUuid;
      if (!pid || !uuid) return;
      const fav = toggleAmarFavorite(pid, uuid);
      cb.showToast(fav ? "Added to Favorites" : "Removed from Favorites");
      cb.rerender();
    });
  });

  // Biometric unlock (Android): amar_features runs the plugin prompt and
  // dispatches this event on success.
  if (!(window as unknown as Record<string, unknown>).__amarBiometricBound) {
    (window as unknown as Record<string, unknown>).__amarBiometricBound = true;
    window.addEventListener("amar-biometric-unlock", () => {
      privacyLocked = false;
      privacyPinEntry = "";
      privacyPinError = "";
      cb.onLockStateChange();
      cb.rerender();
    });
  }
  document.querySelectorAll<HTMLElement>("[data-ph-biometric]").forEach((btn) => {
    btn.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("amar-biometric-request"));
    });
  });

  // Launch or quick-add AI preset
  document.querySelectorAll<HTMLElement>("[data-ph-launch-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.phLaunchPreset;
      const preset = PRIME_AI_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      quickAddPickerOpen = false;
      void cb.quickLaunchPreset(preset);
    });
  });

  // Hub quick actions
  document.querySelectorAll<HTMLElement>("[data-ph-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.phAction;
      if (action === "toggle-quick-add") {
        quickAddPickerOpen = !quickAddPickerOpen;
        cb.rerender();
      } else if (action === "add-account") {
        cb.openAddAccountModal();
      } else if (action === "custom-site") {
        cb.openCustomSiteModal();
      } else if (action === "prompts") {
        cb.openPromptTemplatesModal();
      } else if (action === "theme") {
        cb.openAppearanceModal();
      } else if (action === "goto-accounts") {
        cb.openTab("accounts");
      } else if (action === "goto-broadcast") {
        cb.openTab("broadcast");
      } else if (action === "goto-compare") {
        cb.openTab("compare");
      } else if (action === "lock") {
        lockWorkspaceNow();
        cb.onLockStateChange();
        cb.rerender();
      } else if (action === "amar-tools") {
        openAmarPanel("skills");
        cb.rerender();
      } else if (action === "open-workspace") {
        openAmarPanel("workspace");
        cb.rerender();
      } else if (action === "toggle-hidden") {
        homeShowHidden = !homeShowHidden;
        cb.rerender();
      } else if (action === "lock-settings") {
        openPrivacyLockModal();
        cb.onLockStateChange();
        cb.rerender();
      }
    });
  });

  // Copy text helper buttons
  document.querySelectorAll<HTMLElement>("[data-ph-copy-text]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.dataset.phCopyText || "";
      if (!text) return;
      const ok = await copyToClipboard(text);
      cb.showToast(ok ? "Copied to clipboard" : "Copy failed");
    });
  });

  // Broadcast target toggles & select helpers
  document.querySelectorAll<HTMLElement>("[data-ph-broadcast-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.phBroadcastToggle;
      if (!key) return;
      if (broadcastSelectedKeys.has(key)) broadcastSelectedKeys.delete(key);
      else broadcastSelectedKeys.add(key);
      cb.rerender();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-ph-broadcast-select]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.phBroadcastSelect;
      broadcastSelectedKeys.clear();
      if (mode === "all") {
        for (const a of state.accounts) broadcastSelectedKeys.add(accountTagKey(a.providerId, a.uuid));
      } else if (mode === "connected") {
        for (const a of state.accounts) {
          if (a.authState === "authenticated") broadcastSelectedKeys.add(accountTagKey(a.providerId, a.uuid));
        }
      }
      cb.rerender();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-ph-broadcast-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      broadcastPrompt = btn.dataset.phBroadcastTpl || "";
      cb.rerender();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-ph-broadcast-reuse]").forEach((btn) => {
    btn.addEventListener("click", () => {
      broadcastPrompt = btn.dataset.phBroadcastReuse || "";
      cb.rerender();
    });
  });

  document.querySelector<HTMLElement>("[data-ph-broadcast-clear-history]")?.addEventListener("click", () => {
    broadcastHistory = [];
    saveBroadcastHistory();
    cb.rerender();
  });

  const bcInput = document.querySelector<HTMLTextAreaElement>("#ph-broadcast-input");
  if (bcInput) {
    bcInput.addEventListener("input", () => {
      broadcastPrompt = bcInput.value;
      const sendBtn = document.querySelector<HTMLButtonElement>("#ph-broadcast-send-btn");
      if (sendBtn) {
        sendBtn.disabled = broadcastRunning || broadcastSelectedKeys.size === 0 || !broadcastPrompt.trim();
      }
    });
  }

  document.querySelector<HTMLButtonElement>("#ph-broadcast-send-btn")?.addEventListener("click", async () => {
    // Redacted copy is sent/copied; the input box keeps the original text.
    const prompt = prepareOutboundPrompt(broadcastPrompt, cb.showToast);
    if (!prompt || broadcastSelectedKeys.size === 0 || broadcastRunning) return;
    const targets = state.accounts.filter((a) => broadcastSelectedKeys.has(accountTagKey(a.providerId, a.uuid)));
    if (targets.length === 0) return;
    for (const acc of targets) {
      try {
        trackAmarAccountUse(acc.providerId, acc.uuid, "send");
      } catch {
        // ignore tracking failures
      }
    }

    broadcastRunning = true;
    await copyToClipboard(prompt);

    broadcastResults = targets.map((acc) => {
      const prov = providerMap.get(acc.providerId);
      const native = cb.isNativeAccount(acc);
      return {
        key: accountTagKey(acc.providerId, acc.uuid),
        providerId: acc.providerId,
        uuid: acc.uuid,
        alias: acc.alias,
        providerName: prov?.shortName || prov?.name || acc.providerId,
        mode: native ? "native" : "web",
        status: native ? "sending" : "queued",
      };
    });

    broadcastHistory = [
      {
        id: `${Date.now()}`,
        prompt,
        createdAtMs: Date.now(),
        targetCount: targets.length,
        targetNames: targets.map((a) => a.alias),
      },
      ...broadcastHistory.filter((h) => h.prompt !== prompt),
    ].slice(0, 12);
    saveBroadcastHistory();
    cb.rerender();

    const nativeTargets = broadcastResults.filter((r) => r.mode === "native");
    await Promise.all(
      nativeTargets.map(async (item) => {
        const started = Date.now();
        try {
          const reply = await cb.sendNativeDirectPrompt(item.providerId, item.uuid, prompt);
          item.status = "sent";
          item.elapsedMs = Date.now() - started;
          item.replyPreview = reply ? reply.slice(0, 220) : "Delivered to native session.";
        } catch (err) {
          item.status = "error";
          item.errorText = err instanceof Error ? err.message : String(err);
        }
        cb.rerender();
      })
    );

    broadcastRunning = false;
    const webCount = broadcastResults.filter((r) => r.mode === "web").length;
    if (webCount > 0 && nativeTargets.length === 0) {
      cb.showToast(`Prompt copied! Tap Open on each of the ${webCount} accounts to paste.`);
    } else {
      cb.showToast(`Broadcast finished (${targets.length} accounts)`);
    }
    cb.rerender();
  });

  document.querySelectorAll<HTMLElement>("[data-ph-broadcast-open-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pid = btn.dataset.phBroadcastOpenProvider;
      const uuid = btn.dataset.phBroadcastOpenUuid;
      if (!pid || !uuid) return;
      if (broadcastPrompt.trim()) {
        // Copy the same profiled/redacted prompt that was broadcast,
        // never the raw input (which may contain secrets).
        await copyToClipboard(prepareOutboundPrompt(broadcastPrompt, cb.showToast));
      }
      const match = broadcastResults.find((r) => r.providerId === pid && r.uuid === uuid);
      if (match && match.mode === "web") {
        match.status = "opened";
      }
      try {
        trackAmarAccountUse(pid, uuid, "open");
      } catch {
        // ignore tracking failures
      }
      void cb.openAccount(pid, uuid);
    });
  });

  // Compare bindings
  document.querySelectorAll<HTMLElement>("[data-ph-compare-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.phCompareToggle;
      if (!key) return;
      if (compareSelectedKeys.has(key)) {
        compareSelectedKeys.delete(key);
      } else {
        if (compareSelectedKeys.size >= 4) {
          cb.showToast("Select up to 4 accounts to compare");
          return;
        }
        compareSelectedKeys.add(key);
      }
      cb.rerender();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-ph-compare-mob-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.phCompareMobTab;
      if (!key) return;
      compareMobileActiveKey = key;
      cb.rerender();
    });
  });

  const cmpInput = document.querySelector<HTMLTextAreaElement>("#ph-compare-input");
  if (cmpInput) {
    cmpInput.addEventListener("input", () => {
      comparePrompt = cmpInput.value;
      const runBtn = document.querySelector<HTMLButtonElement>("#ph-compare-run-btn");
      if (runBtn) {
        runBtn.disabled = compareRunning || compareSelectedKeys.size === 0 || !comparePrompt.trim();
      }
    });
  }

  document.querySelectorAll<HTMLTextAreaElement>("[data-ph-compare-paste]").forEach((ta) => {
    ta.addEventListener("input", () => {
      const key = ta.dataset.phComparePaste;
      const col = compareColumns.find((c) => c.key === key);
      if (col) {
        col.responseText = ta.value;
      }
    });
  });

  document.querySelector<HTMLButtonElement>("#ph-compare-run-btn")?.addEventListener("click", async () => {
    // Redacted copy is sent/copied; the input box keeps the original text.
    const prompt = prepareOutboundPrompt(comparePrompt, cb.showToast);
    if (!prompt || compareSelectedKeys.size === 0 || compareRunning) return;
    const targets = state.accounts.filter((a) => compareSelectedKeys.has(accountTagKey(a.providerId, a.uuid)));
    if (targets.length === 0) return;
    for (const acc of targets) {
      try {
        trackAmarAccountUse(acc.providerId, acc.uuid, "send");
      } catch {
        // ignore tracking failures
      }
    }

    compareRunning = true;
    await copyToClipboard(prompt);

    compareColumns = targets.map((acc) => {
      const prov = providerMap.get(acc.providerId);
      const native = cb.isNativeAccount(acc);
      return {
        key: accountTagKey(acc.providerId, acc.uuid),
        providerId: acc.providerId,
        uuid: acc.uuid,
        alias: acc.alias,
        providerName: prov?.shortName || prov?.name || acc.providerId,
        mode: native ? "native" : "web",
        status: native ? "running" : "web_ready",
        responseText: "",
      };
    });
    compareMobileActiveKey = compareColumns[0]?.key ?? "";
    cb.rerender();

    await Promise.all(
      compareColumns
        .filter((c) => c.mode === "native")
        .map(async (col) => {
          const started = Date.now();
          try {
            const reply = await cb.sendNativeDirectPrompt(col.providerId, col.uuid, prompt);
            col.responseText = reply || "(Sent — open chat to view streaming reply)";
            col.elapsedMs = Date.now() - started;
            col.status = "done";
          } catch (err) {
            col.status = "error";
            col.errorText = err instanceof Error ? err.message : String(err);
          }
          cb.rerender();
        })
    );

    compareRunning = false;
    cb.rerender();
  });

  document.querySelector<HTMLButtonElement>("#ph-compare-save-note-btn")?.addEventListener("click", async () => {
    const sections = compareColumns
      .filter((c) => c.responseText.trim())
      .map((c) => `## ${c.alias} (${c.providerName})\n\n${c.responseText.trim()}`);
    if (sections.length === 0) return;
    const title = `Compare: ${comparePrompt.trim().slice(0, 48) || "AI Answers"}`;
    const body = `**Prompt:** ${comparePrompt.trim()}\n\n${sections.join("\n\n---\n\n")}`;
    await cb.saveNote(title, body);
    cb.showToast("Saved comparison to Notes");
  });

  // Privacy Lock keypad bindings
  document.querySelectorAll<HTMLElement>("[data-ph-pin-key]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const key = btn.dataset.phPinKey;
      if (!key) return;
      if (key === "back") {
        privacyPinEntry = privacyPinEntry.slice(0, -1);
        privacyPinError = "";
        cb.rerender();
        return;
      }
      if (privacyPinEntry.length >= 4) return;
      privacyPinEntry += key;
      privacyPinError = "";
      if (privacyPinEntry.length === 4) {
        const candidate = await hashPin(privacyPinEntry);
        if (candidate === privacyPinHash) {
          privacyLocked = false;
          privacyPinEntry = "";
          privacyPinError = "";
          cb.onLockStateChange();
          cb.rerender();
          return;
        }
        privacyPinEntry = "";
        privacyPinError = "Incorrect PIN. Try again.";
      }
      cb.rerender();
    });
  });

  // Privacy PIN modal bindings
  document.querySelectorAll<HTMLElement>("[data-ph-pin-modal-close]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target !== ev.currentTarget && !el.classList.contains("ph-icon-btn") && !el.classList.contains("ph-btn")) {
        return;
      }
      privacyModalOpen = false;
      cb.onLockStateChange();
      cb.rerender();
    });
  });
  document.querySelector<HTMLElement>("[data-ph-modal-stop]")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
  });

  const pinNewEl = document.querySelector<HTMLInputElement>("#ph-pin-new-input");
  pinNewEl?.addEventListener("input", () => {
    privacyDraftPin = pinNewEl.value.replace(/\D/g, "").slice(0, 4);
    pinNewEl.value = privacyDraftPin;
  });
  const pinConfirmEl = document.querySelector<HTMLInputElement>("#ph-pin-confirm-input");
  pinConfirmEl?.addEventListener("input", () => {
    privacyDraftConfirm = pinConfirmEl.value.replace(/\D/g, "").slice(0, 4);
    pinConfirmEl.value = privacyDraftConfirm;
  });
  const pinCurEl = document.querySelector<HTMLInputElement>("#ph-pin-cur-input");
  pinCurEl?.addEventListener("input", () => {
    privacyDraftPin = pinCurEl.value.replace(/\D/g, "").slice(0, 4);
    pinCurEl.value = privacyDraftPin;
  });

  document.querySelector<HTMLButtonElement>("#ph-pin-save-btn")?.addEventListener("click", async () => {
    if (privacyDraftPin.length !== 4) {
      privacyModalError = "Enter a 4-digit numeric PIN.";
      cb.rerender();
      return;
    }
    if (privacyDraftPin !== privacyDraftConfirm) {
      privacyModalError = "PINs do not match.";
      cb.rerender();
      return;
    }
    privacyPinHash = await hashPin(privacyDraftPin);
    try {
      localStorage.setItem(PRIVACY_PIN_KEY, privacyPinHash);
    } catch {
      // ignore
    }
    privacyModalOpen = false;
    privacyDraftPin = "";
    privacyDraftConfirm = "";
    privacyModalError = "";
    cb.onLockStateChange();
    cb.showToast("Privacy PIN Lock enabled");
    cb.rerender();
  });

  document.querySelector<HTMLButtonElement>("#ph-pin-lock-now-btn")?.addEventListener("click", () => {
    privacyModalOpen = false;
    privacyLocked = true;
    privacyPinEntry = "";
    privacyPinError = "";
    cb.onLockStateChange();
    cb.rerender();
  });

  document.querySelector<HTMLButtonElement>("#ph-pin-remove-btn")?.addEventListener("click", async () => {
    if (privacyDraftPin.length !== 4) {
      privacyModalError = "Enter your current 4-digit PIN.";
      cb.rerender();
      return;
    }
    const candidate = await hashPin(privacyDraftPin);
    if (candidate !== privacyPinHash) {
      privacyModalError = "Current PIN is incorrect.";
      cb.rerender();
      return;
    }
    privacyPinHash = "";
    privacyLocked = false;
    privacyModalOpen = false;
    privacyDraftPin = "";
    privacyModalError = "";
    try {
      localStorage.removeItem(PRIVACY_PIN_KEY);
    } catch {
      // ignore
    }
    cb.onLockStateChange();
    cb.showToast("Privacy PIN Lock disabled");
    cb.rerender();
  });
}

export function getActiveAccountKeyMatch(a: AccountKey | null, b: AccountKey): boolean {
  return Boolean(a && a.providerId === b.providerId && a.uuid === b.uuid);
}
