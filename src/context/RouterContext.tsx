import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface RouterContextValue {
  pathname: string;
  search: string;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function parseUrl(to: string): { pathname: string; search: string } {
  const [rawPath, rawQuery] = to.split('?');
  const pathname = rawPath ? (rawPath.startsWith('/') ? rawPath : `/${rawPath}`) : '/';
  const search = rawQuery ? `?${rawQuery}` : '';
  return { pathname, search };
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [locationState, setLocationState] = useState(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
    search: typeof window !== 'undefined' ? window.location.search || '' : '',
  }));

  useEffect(() => {
    const onPopState = () => {
      setLocationState({
        pathname: window.location.pathname || '/',
        search: window.location.search || '',
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const next = parseUrl(to);
    const fullUrl = `${next.pathname}${next.search}`;
    if (options?.replace) {
      window.history.replaceState(null, '', fullUrl);
    } else {
      window.history.pushState(null, '', fullUrl);
    }
    setLocationState(next);
  }, []);

  const value = useMemo(
    () => ({
      pathname: locationState.pathname,
      search: locationState.search,
      navigate,
    }),
    [locationState.pathname, locationState.search, navigate],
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

export function useSearchParams(): [URLSearchParams, (next: URLSearchParams | string, opts?: { replace?: boolean }) => void] {
  const { pathname, search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);

  const setParams = useCallback(
    (next: URLSearchParams | string, opts?: { replace?: boolean }) => {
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
}

export function Link({ to, replace, onClick, children, ...rest }: LinkProps) {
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
    navigate(to, { replace });
  };
  return (
    <a href={to} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
