// Связка с Telegram для слоя зрителя — без сервера:
//   • внутри Telegram (мини-приложение) — имя человека, сохранение прогресса в облаке Telegram
//     (CloudStorage), «Поделиться» через окно отправки, кнопка «Назад», лёгкая вибрация;
//   • в обычном браузере — то же самое локально (localStorage) и обычные ссылки.
// Скрипт Telegram подгружается только если страницу открыл сам Telegram — в браузере никаких
// внешних загрузок нет.
import { ENGINE_NAME } from '../config';

type TgWebApp = {
  version?: string;
  isVersionAtLeast?(v: string): boolean;
  ready(): void;
  expand(): void;
  initDataUnsafe?: { user?: { first_name?: string }; start_param?: string };
  CloudStorage?: { setItem(k: string, v: string, cb?: (e: unknown) => void): void; getItem(k: string, cb: (e: unknown, v?: string) => void): void };
  openTelegramLink?(url: string): void;
  BackButton?: { show(): void; hide(): void; onClick(f: () => void): void; offClick(f: () => void): void };
  HapticFeedback?: { notificationOccurred(t: 'success' | 'error' | 'warning'): void; impactOccurred(t: 'light' | 'medium'): void };
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  disableVerticalSwipes?(): void;
};

/** Ссылка на мини-приложение, когда появится бот (например https://t.me/имя_бота/движок). Пока пусто — делимся адресом страницы. */
export const TG_APP_LINK = 'https://t.me/chertezh_engine_bot/engine';
/** Адрес репозитория на GitHub, когда он появится. Пока пусто — строки «Исходники — на GitHub» нет. */
export const GITHUB_LINK = 'https://github.com/trone88833-cpu/chertezh';

let tg: TgWebApp | null = null;

/** открыта ли страница внутри Telegram */
export function insideTelegram() {
  return typeof location !== 'undefined' && (location.hash.includes('tgWebAppData') || !!(window as unknown as { TelegramWebviewProxy?: unknown }).TelegramWebviewProxy);
}

export async function initTelegram(): Promise<TgWebApp | null> {
  if (!insideTelegram()) return null;
  await new Promise<void>((res) => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onload = () => res();
    s.onerror = () => res();
    document.head.appendChild(s);
  });
  tg = (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp ?? null;
  if (tg) {
    // старые версии Telegram часть методов не знают и бросают ошибку — приложение от этого падать не должно
    safe(() => tg!.ready());
    safe(() => tg!.expand());
    if (atLeast('6.1')) safe(() => tg!.setHeaderColor?.('#16181c'));
    if (atLeast('6.1')) safe(() => tg!.setBackgroundColor?.('#16181c'));
    if (atLeast('7.7')) safe(() => tg!.disableVerticalSwipes?.());
  }
  return tg;
}

function safe(f: () => void) {
  try {
    f();
  } catch {
    /* метод не поддержан этой версией Telegram */
  }
}
function atLeast(v: string) {
  try {
    return !!tg?.isVersionAtLeast?.(v);
  } catch {
    return false;
  }
}
/** облако Telegram — с версии 6.9; раньше вызов бросает WebAppMethodUnsupported */
function cloud() {
  return tg?.CloudStorage && atLeast('6.9') ? tg.CloudStorage : null;
}

export function userName(): string {
  return tg?.initDataUnsafe?.user?.first_name?.trim() || '';
}

/** параметр запуска: в Telegram — startapp, в браузере — ?m= */
export function startParam(): string {
  const q = new URLSearchParams(location.search);
  return tg?.initDataUnsafe?.start_param || q.get('m') || q.get('startapp') || '';
}

const KEY = 'chertezh-studio-v1';

export async function loadProgress<T>(): Promise<T | null> {
  const parse = (s: string | null | undefined) => {
    try {
      return s ? (JSON.parse(s) as T) : null;
    } catch {
      return null;
    }
  };
  const cs = cloud();
  if (cs) {
    const v = await new Promise<string | undefined>((res) => {
      try {
        cs.getItem(KEY, (_e, val) => res(val));
      } catch {
        res(undefined);
      }
      setTimeout(() => res(undefined), 3000); // облако не ответило — берём сохранённое в браузере
    });
    const p = parse(v);
    if (p) return p;
  }
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function saveProgress(p: unknown) {
  const s = JSON.stringify(p);
  try {
    localStorage.setItem(KEY, s);
  } catch {
    /* приватный режим браузера — без сохранения */
  }
  // в облаке Telegram значение до 4096 знаков; прогресс короче, а обрезанный JSON всё равно не прочитался бы
  const cs = cloud();
  if (cs && s.length <= 4096) safe(() => cs.setItem(KEY, s));
}

/** ссылка на приложение (с миссией или без) */
export function appLink(param = '') {
  if (TG_APP_LINK) return param ? `${TG_APP_LINK}?startapp=${param}` : TG_APP_LINK;
  const base = location.origin + location.pathname;
  return param ? `${base}?m=${param}` : base;
}

/** «Поделиться»: окно отправки Telegram (t.me/share), без сервера */
export function share(text: string, param = '') {
  const url = `https://t.me/share/url?url=${encodeURIComponent(appLink(param))}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) {
    try {
      tg.openTelegramLink(url);
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  } else window.open(url, '_blank', 'noopener');
  return url;
}

export function haptic(kind: 'success' | 'light' = 'light') {
  if (!atLeast('6.1')) return;
  safe(() => (kind === 'success' ? tg?.HapticFeedback?.notificationOccurred('success') : tg?.HapticFeedback?.impactOccurred('light')));
}

let backFn: (() => void) | null = null;
export function backButton(fn: (() => void) | null) {
  const bb = tg?.BackButton;
  if (!bb || !atLeast('6.1')) return;
  safe(() => {
    if (backFn) bb.offClick(backFn);
    backFn = fn;
    if (fn) {
      bb.onClick(fn);
      bb.show();
    } else bb.hide();
  });
}

export const APP_TITLE = ENGINE_NAME;
