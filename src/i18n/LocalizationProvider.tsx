import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { translatePhrase } from './translations';

export type Lang = 'ru' | 'en';

const STORAGE_KEY = 'omnimail_lang';
const DEFAULT_LANG: Lang = 'ru';

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  /** Explicit translation for strings rendered outside the observed tree. */
  t: (phrase: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: DEFAULT_LANG,
  setLang: () => undefined,
  toggleLang: () => undefined,
  t: (s) => s,
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

function readInitialLang(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'ru' || stored === 'en') return stored;
  } catch {
    /* localStorage unavailable — fall back to default */
  }
  return DEFAULT_LANG;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'INPUT']);
const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'];

function translateTextNode(node: Text): void {
  const raw = node.nodeValue;
  if (!raw || !/[A-Za-z]/.test(raw)) return;
  const parent = node.parentElement;
  if (parent && SKIP_TAGS.has(parent.tagName)) return;
  if (parent?.closest('[data-no-translate="true"]')) return;

  const leadMatch = raw.match(/^\s*/);
  const trailMatch = raw.match(/\s*$/);
  const lead = leadMatch ? leadMatch[0] : '';
  const trail = trailMatch ? trailMatch[0] : '';
  const core = raw.slice(lead.length, raw.length - trail.length);
  if (!core.trim()) return;
  const translated = translatePhrase(core);
  if (translated !== core) {
    node.nodeValue = lead + translated + trail;
  }
}

function translateElementAttributes(el: Element): void {
  if (el.closest('[data-no-translate="true"]')) return;
  for (const attr of TRANSLATABLE_ATTRS) {
    const value = el.getAttribute(attr);
    if (!value || !/[A-Za-z]/.test(value)) continue;
    const translated = translatePhrase(value);
    if (translated !== value) el.setAttribute(attr, translated);
  }
}

function processSubtree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  const el = root as Element;
  if (el.nodeType === Node.ELEMENT_NODE) translateElementAttributes(el);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (parent && SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent?.closest('[data-no-translate="true"]')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let current = walker.nextNode();
  while (current) {
    translateTextNode(current as Text);
    current = walker.nextNode();
  }
  if (el.querySelectorAll) {
    el.querySelectorAll('input,textarea,[placeholder],[title],[aria-label]').forEach((n) => {
      if (n !== el) translateElementAttributes(n);
    });
  }
}

/**
 * Observes the rendered React tree and translates English text nodes into the
 * active language. The observer only reacts to added nodes (not character
 * data), which keeps it loop-free: replacing a node value does not schedule
 * another childList mutation.
 */
function useDomTranslator(lang: Lang): void {
  useEffect(() => {
    if (lang !== 'ru') {
      document.documentElement.lang = 'en';
      return;
    }
    document.documentElement.lang = 'ru';

    // Translate the initial tree after React's first paint.
    const initial = window.setTimeout(() => processSubtree(document.body), 60);

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => processSubtree(node));
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // React may replace attribute values on re-render; re-apply on a light
    // interval only for the cheap attribute pass over interactive controls.
    const attrTimer = window.setInterval(() => {
      document
        .querySelectorAll<HTMLElement>('[placeholder],[title],[aria-label]')
        .forEach((el) => translateElementAttributes(el));
    }, 1500);

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(attrTimer);
      observer.disconnect();
    };
  }, [lang]);
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readInitialLang);
  useDomTranslator(lang);

  const setLang = useCallback((next: Lang) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    // Full reload guarantees React re-renders from source strings and the
    // observer either installs (ru) or stays off (en) without stale nodes.
    window.location.reload();
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'ru' ? 'en' : 'ru');
  }, [lang, setLang]);

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang, toggleLang, t: translatePhrase }),
    [lang, setLang, toggleLang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Compact RU/EN switch for sidebars/headers. Reloads on change. */
export function LanguageToggle({ className = '' }: { className?: string }) {
  const { lang, setLang } = useI18n();
  const base =
    'inline-flex items-center gap-0.5 rounded-md border border-slate-700 bg-slate-900/80 p-0.5 text-[10px] font-bold leading-none';
  const pill = (active: boolean) =>
    `px-1.5 py-1 rounded ${active ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'}`;
  return (
    <span data-no-translate="true" className={`${base} ${className}`} title="Interface language / Язык интерфейса">
      <button type="button" className={pill(lang === 'ru')} onClick={() => setLang('ru')} aria-pressed={lang === 'ru'}>
        RU
      </button>
      <button type="button" className={pill(lang === 'en')} onClick={() => setLang('en')} aria-pressed={lang === 'en'}>
        EN
      </button>
    </span>
  );
}
