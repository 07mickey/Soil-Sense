import { en } from "./en.js";
import { kn } from "./kn.js";

const STORAGE_KEY = "soil_sense_lang";

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", htmlLang: "en", intlLocale: "en-IN" },
  { code: "kn", label: "ಕನ್ನಡ", htmlLang: "kn", intlLocale: "kn-IN" },
];

const DICTIONARIES = { en, kn };

function normalizeLang(lang) {
  const clean = String(lang || "").trim().toLowerCase();
  return DICTIONARIES[clean] ? clean : null;
}

let currentLang = normalizeLang(readStoredLanguage()) || "en";

function readStoredLanguage() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredLanguage(lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function getLanguage() {
  return currentLang;
}

export function getLanguageMeta(lang = currentLang) {
  return SUPPORTED_LANGUAGES.find((item) => item.code === lang) || SUPPORTED_LANGUAGES[0];
}

export function t(key, params = {}) {
  const dict = DICTIONARIES[currentLang] || en;
  const raw = dict[key] ?? en[key] ?? key;
  if (!params || typeof raw !== "string") return raw;
  return raw.replace(/\{(\w+)\}/g, (_, token) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token] ?? "") : `{${token}}`
  );
}

export function formatDate(value, options = { year: "numeric", month: "short", day: "numeric" }) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(getLanguageMeta().intlLocale, options).format(date);
  } catch {
    return String(value);
  }
}

export function formatNumber(value, options = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? "—");
  try {
    return new Intl.NumberFormat(getLanguageMeta().intlLocale, options).format(num);
  } catch {
    return String(value);
  }
}

export function applyDocumentLanguage(lang = currentLang) {
  const meta = getLanguageMeta(lang);
  document.documentElement.lang = meta.htmlLang;
  document.title = t("app.title");
}

export function initLanguage(user = null) {
  const userLang = normalizeLang(user?.preferred_language);
  const storedLang = normalizeLang(readStoredLanguage());
  const next = userLang || storedLang || "en";
  currentLang = next;
  writeStoredLanguage(next);
  applyDocumentLanguage(next);
  return currentLang;
}

export function setLanguage(lang, { emit = true } = {}) {
  const next = normalizeLang(lang) || "en";
  const changed = next !== currentLang;
  currentLang = next;
  writeStoredLanguage(next);
  applyDocumentLanguage(next);
  if (emit && changed) {
    window.dispatchEvent(new CustomEvent("soilsense:langchange", { detail: { lang: next } }));
  }
  return currentLang;
}

export function renderLanguageSelector({ compact = false } = {}) {
  const buttons = SUPPORTED_LANGUAGES.map((item) => {
    const active = item.code === currentLang;
    return `<button type="button" class="lang-btn ${active ? "active" : ""}" data-lang-select="${item.code}" aria-pressed="${active ? "true" : "false"}" lang="${item.htmlLang}">${item.label}</button>`;
  }).join('<span class="lang-sep" aria-hidden="true">|</span>');

  return `<div class="lang-switcher ${compact ? "lang-switcher--compact" : ""}" role="group" aria-label="${t("lang.selectorLabel")}">${buttons}</div>`;
}
