import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type NavigationAction = 'PUSH' | 'REPLACE' | 'POP';

export interface NavigateOptions {
  replace?: boolean;
  /** Skip automatic scroll-to-top on PUSH (e.g. caller scrolls smoothly itself). */
  skipScrollTop?: boolean;
  /** Attempt to restore the saved scroll position for the target URL (e.g. in-app back link). */
  restoreScroll?: boolean;
}

export interface ShopBrowseState {
  url: string;
  cat: string;
  offers: boolean;
  fav: boolean;
  q: string;
  sort: string;
  page: number;
  scrollY: number;
  ts: number;
}

interface RouterContextValue {
  pathname: string;
  search: string;
  action: NavigationAction;
  entryKey: string;
  navId: number;
  restoreScrollOnNav: boolean;
  skipScrollTopOnNav: boolean;
  navigate: (to: string, options?: NavigateOptions) => void;
  getSavedScroll: (entryKey?: string, fallbackUrl?: string) => number | null;
  saveCurrentScroll: () => void;
  saveShopBrowseState: (state: Omit<ShopBrowseState, 'scrollY' | 'ts'> & { scrollY?: number }) => void;
  getShopBrowseState: () => ShopBrowseState | null;
  clearShopBrowseState: () => void;
  markShopResetIntent: () => void;
  consumeShopResetIntent: () => boolean;
  goBackToShop: (fallbackUrl?: string) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

const SCROLL_STORAGE_KEY = 'newtech_scroll_positions_v1';
const LAST_SHOP_STATE_KEY = 'newtech_last_shop_state_v1';
const MAX_SCROLL_ENTRIES = 60;
const SHOP_STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function makeEntryKey(): string {
  return `nt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseUrl(to: string): { pathname: string; search: string } {
  const [rawPath, rawQuery] = String(to || '/').split('?');
  const pathname = rawPath ? (rawPath.startsWith('/') ? rawPath : `/${rawPath}`) : '/';
  const cleanQuery = (rawQuery || '').split('#')[0];
  const search = cleanQuery ? `?${cleanQuery}` : '';
  return { pathname, search };
}

function readScrollStore(): Record<string, number> {
  try {
    if (typeof sessionStorage === 'undefined') return {};
    const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

function writeScrollStore(store: Record<string, number>): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const keys = Object.keys(store);
    const trimmed = keys.length > MAX_SCROLL_ENTRIES ? keys.slice(keys.length - MAX_SCROLL_ENTRIES) : keys;
    const compact: Record<string, number> = {};
    for (const k of trimmed) compact[k] = Math.round(store[k]);
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

export function readStoredShopBrowseState(): ShopBrowseState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LAST_SHOP_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShopBrowseState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const ts = Number(parsed.ts || 0);
    if (!ts || Date.now() - ts > SHOP_STATE_TTL_MS) return null;
    const url = typeof parsed.url === 'string' && parsed.url.startsWith('/shop') ? parsed.url : '/shop';
    const page = Math.max(1, Math.floor(Number(parsed.page) || 1));
    const scrollY = Math.max(0, Math.round(Number(parsed.scrollY) || 0));
    return {
      url,
      cat: typeof parsed.cat === 'string' && parsed.cat.trim() ? parsed.cat.trim() : 'all',
      offers: Boolean(parsed.offers),
      fav: Boolean(parsed.fav),
      q: typeof parsed.q === 'string' ? parsed.q : '',
      sort: typeof parsed.sort === 'string' && parsed.sort.trim() ? parsed.sort.trim() : 'featured',
      page,
      scrollY,
      ts,
    };
  } catch {
    return null;
  }
}

function writeStoredShopBrowseState(state: ShopBrowseState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LAST_SHOP_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function clearStoredShopBrowseState(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(LAST_SHOP_STATE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getCurrentHistoryEntryKey(): string {
  if (typeof window === 'undefined') return 'ssr';
  const st = window.history.state as { __ntKey?: unknown } | null;
  if (st && typeof st.__ntKey === 'string' && st.__ntKey) {
    return st.__ntKey;
  }
  const fresh = makeEntryKey();
  const baseState = st && typeof st === 'object' ? st : {};
  try {
    window.history.replaceState(
      { ...baseState, __ntKey: fresh },
      '',
      `${window.location.pathname}${window.location.search}${window.location.hash || ''}`,
    );
  } catch {
    // Ignore restricted history environments
  }
  return fresh;
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const scrollMapRef = useRef<Record<string, number>>(readScrollStore());
  const visitedStackRef = useRef<string[]>([]);
  const shopResetIntentRef = useRef(false);

  const [locationState, setLocationState] = useState<{
    pathname: string;
    search: string;
    action: NavigationAction;
    entryKey: string;
    navId: number;
    restoreScrollOnNav: boolean;
    skipScrollTopOnNav: boolean;
  }>(() => {
    if (typeof window === 'undefined') {
      return {
        pathname: '/',
        search: '',
        action: 'POP',
        entryKey: 'ssr',
        navId: 0,
        restoreScrollOnNav: false,
        skipScrollTopOnNav: false,
      };
    }
    const entryKey = getCurrentHistoryEntryKey();
    const pathname = window.location.pathname || '/';
    const search = window.location.search || '';
    visitedStackRef.current = [`${pathname}${search}`];
    return {
      pathname,
      search,
      action: 'POP',
      entryKey,
      navId: 0,
      restoreScrollOnNav: pathname === '/shop',
      skipScrollTopOnNav: false,
    };
  });

  const activeLocRef = useRef(locationState);
  activeLocRef.current = locationState;

  // Disable native scroll restoration so browser doesn't fight async product hydration / SPA renders.
  useEffect(() => {
    if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) return;
    const prev = window.history.scrollRestoration;
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      // ignore
    }
    return () => {
      try {
        window.history.scrollRestoration = prev;
      } catch {
        // ignore
      }
    };
  }, []);

  const persistScrollFor = useCallback((entryKey: string, urlKey: string, y: number) => {
    const safeY = Math.max(0, Math.round(Number(y) || 0));
    const map = scrollMapRef.current;
    map[`k:${entryKey}`] = safeY;
    map[`u:${urlKey}`] = safeY;
    writeScrollStore(map);

    if (urlKey === '/shop' || urlKey.startsWith('/shop?')) {
      const existing = readStoredShopBrowseState();
      if (existing) {
        writeStoredShopBrowseState({
          ...existing,
          url: urlKey,
          scrollY: safeY,
          ts: Date.now(),
        });
      }
    }
  }, []);

  const saveCurrentScroll = useCallback(() => {
    if (typeof window === 'undefined') return;
    const cur = activeLocRef.current;
    const urlKey = `${cur.pathname}${cur.search}`;
    persistScrollFor(cur.entryKey, urlKey, window.scrollY || 0);
  }, [persistScrollFor]);

  // Save scroll on page refresh / tab close / backgrounding so reload restores the exact spot.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSave = () => saveCurrentScroll();
    window.addEventListener('pagehide', onSave);
    window.addEventListener('beforeunload', onSave);
    return () => {
      window.removeEventListener('pagehide', onSave);
      window.removeEventListener('beforeunload', onSave);
    };
  }, [saveCurrentScroll]);

  // Listen to browser / mobile hardware back & forward buttons.
  useEffect(() => {
    const onPopState = () => {
      const pathname = window.location.pathname || '/';
      const search = window.location.search || '';
      const st = window.history.state as { __ntKey?: unknown } | null;
      const entryKey =
        st && typeof st.__ntKey === 'string' && st.__ntKey
          ? st.__ntKey
          : getCurrentHistoryEntryKey();
      const nextUrl = `${pathname}${search}`;
      const stack = visitedStackRef.current;
      if (stack.length >= 2 && stack[stack.length - 2] === nextUrl) {
        stack.pop();
      } else if (stack[stack.length - 1] !== nextUrl) {
        stack.push(nextUrl);
      }
      setLocationState((prev) => ({
        pathname,
        search,
        action: 'POP',
        entryKey,
        navId: prev.navId + 1,
        restoreScrollOnNav: true,
        skipScrollTopOnNav: false,
      }));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback(
    (to: string, options?: NavigateOptions) => {
      const next = parseUrl(to);
      const fullUrl = `${next.pathname}${next.search}`;
      const cur = activeLocRef.current;
      const curUrl = `${cur.pathname}${cur.search}`;

      // Save current scroll position before leaving the page.
      if (!options?.replace) {
        persistScrollFor(cur.entryKey, curUrl, typeof window !== 'undefined' ? window.scrollY || 0 : 0);
      }

      if (options?.replace) {
        const currentKey = cur.entryKey || makeEntryKey();
        const st = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
        window.history.replaceState({ ...st, __ntKey: currentKey }, '', fullUrl);
        if (visitedStackRef.current.length > 0) {
          visitedStackRef.current[visitedStackRef.current.length - 1] = fullUrl;
        } else {
          visitedStackRef.current = [fullUrl];
        }
        setLocationState((prev) => ({
          pathname: next.pathname,
          search: next.search,
          action: 'REPLACE',
          entryKey: currentKey,
          navId: prev.navId + 1,
          restoreScrollOnNav: Boolean(options?.restoreScroll),
          skipScrollTopOnNav: Boolean(options?.skipScrollTop),
        }));
      } else {
        const nextKey = makeEntryKey();
        window.history.pushState({ __ntKey: nextKey }, '', fullUrl);
        visitedStackRef.current.push(fullUrl);
        if (visitedStackRef.current.length > 50) {
          visitedStackRef.current.shift();
        }
        setLocationState((prev) => ({
          pathname: next.pathname,
          search: next.search,
          action: 'PUSH',
          entryKey: nextKey,
          navId: prev.navId + 1,
          restoreScrollOnNav: Boolean(options?.restoreScroll),
          skipScrollTopOnNav: Boolean(options?.skipScrollTop),
        }));
      }
    },
    [persistScrollFor],
  );

  const getSavedScroll = useCallback((entryKey?: string, fallbackUrl?: string): number | null => {
    const map = scrollMapRef.current;
    if (entryKey && typeof map[`k:${entryKey}`] === 'number') {
      return map[`k:${entryKey}`];
    }
    if (fallbackUrl && typeof map[`u:${fallbackUrl}`] === 'number') {
      return map[`u:${fallbackUrl}`];
    }
    if (fallbackUrl && (fallbackUrl === '/shop' || fallbackUrl.startsWith('/shop?'))) {
      const saved = readStoredShopBrowseState();
      if (saved && saved.url === fallbackUrl && saved.scrollY > 0) {
        return saved.scrollY;
      }
    }
    return null;
  }, []);

  const saveShopBrowseState = useCallback(
    (state: Omit<ShopBrowseState, 'scrollY' | 'ts'> & { scrollY?: number }) => {
      const existing = readStoredShopBrowseState();
      const sameUrl = Boolean(existing && existing.url === state.url);
      let nextScrollY = 0;
      if (typeof state.scrollY === 'number') {
        nextScrollY = state.scrollY;
      } else if (sameUrl && existing) {
        // Keep the saved scrollY on remount (before ScrollManager restores it).
        nextScrollY = existing.scrollY;
      } else if (typeof window !== 'undefined' && window.location.pathname === '/shop') {
        nextScrollY = window.scrollY || 0;
      }
      writeStoredShopBrowseState({
        ...state,
        scrollY: Math.max(0, Math.round(nextScrollY)),
        ts: Date.now(),
      });
    },
    [],
  );

  const getShopBrowseState = useCallback(() => readStoredShopBrowseState(), []);

  const clearShopBrowseState = useCallback(() => {
    clearStoredShopBrowseState();
  }, []);

  const markShopResetIntent = useCallback(() => {
    shopResetIntentRef.current = true;
    clearStoredShopBrowseState();
  }, []);

  const consumeShopResetIntent = useCallback(() => {
    const val = shopResetIntentRef.current;
    shopResetIntentRef.current = false;
    return val;
  }, []);

  const goBackToShop = useCallback(
    (fallbackUrl?: string) => {
      const saved = readStoredShopBrowseState();
      const targetUrl = fallbackUrl || saved?.url || '/shop';
      const stack = visitedStackRef.current;
      const prevUrl = stack.length >= 2 ? stack[stack.length - 2] : '';

      // If the immediate previous entry in this tab's history is the target /shop URL,
      // step back cleanly so browser history stays tidy and scroll restores via POP.
      if (prevUrl && (prevUrl === '/shop' || prevUrl.startsWith('/shop?')) && (!fallbackUrl || prevUrl === targetUrl)) {
        window.history.back();
        return;
      }
      navigate(targetUrl, { restoreScroll: true });
    },
    [navigate],
  );

  const value = useMemo(
    () => ({
      pathname: locationState.pathname,
      search: locationState.search,
      action: locationState.action,
      entryKey: locationState.entryKey,
      navId: locationState.navId,
      restoreScrollOnNav: locationState.restoreScrollOnNav,
      skipScrollTopOnNav: locationState.skipScrollTopOnNav,
      navigate,
      getSavedScroll,
      saveCurrentScroll,
      saveShopBrowseState,
      getShopBrowseState,
      clearShopBrowseState,
      markShopResetIntent,
      consumeShopResetIntent,
      goBackToShop,
    }),
    [
      locationState,
      navigate,
      getSavedScroll,
      saveCurrentScroll,
      saveShopBrowseState,
      getShopBrowseState,
      clearShopBrowseState,
      markShopResetIntent,
      consumeShopResetIntent,
      goBackToShop,
    ],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used inside RouterProvider');
  return ctx;
}

export function useLocation() {
  const { pathname, search } = useRouter();
  return { pathname, search };
}

export function useNavigate() {
  const { navigate } = useRouter();
  return navigate;
}

export function useSearchParams(): [
  URLSearchParams,
  (next: URLSearchParams | string, opts?: NavigateOptions) => void,
] {
  const { pathname, search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);

  const setParams = useCallback(
    (next: URLSearchParams | string, opts?: NavigateOptions) => {
      const qs = typeof next === 'string' ? next : next.toString();
      const target = qs ? `${pathname}?${qs.replace(/^\?/, '')}` : pathname;
      navigate(target, opts);
    },
    [pathname, navigate],
  );

  return [params, setParams];
}

interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  replace?: boolean;
  restoreScroll?: boolean;
  skipScrollTop?: boolean;
}

export function Link({ to, replace, restoreScroll, skipScrollTop, onClick, children, ...rest }: LinkProps) {
  const navigate = useNavigate();
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(e);
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      rest.target === '_blank'
    ) {
      return;
    }
    e.preventDefault();
    navigate(to, { replace, restoreScroll, skipScrollTop });
  };
  return (
    <a href={to} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
