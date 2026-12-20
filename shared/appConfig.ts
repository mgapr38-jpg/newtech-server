/**
 * Shared application URL and origin configuration for the separated
 * Storefront (e.g. https://www.example.com) and Admin Dashboard
 * (e.g. https://admin.example.com) applications.
 *
 * All values come from public browser-safe VITE_* env vars or runtime
 * origin heuristics. No secrets are stored here.
 */

export interface AppUrlsConfig {
  storeUrl: string;
  adminUrl: string;
  adminSubdomainPrefix: string;
}

function normalizeOriginUrl(raw: string | undefined): string {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return '';
}

function getViteEnv(): Record<string, string | undefined> {
  try {
    return ((import.meta as { env?: Record<string, string | undefined> }).env || {});
  } catch {
    return {};
  }
}

export function isAdminHostname(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  return host.startsWith('admin.') || host.startsWith('dashboard.') || host.startsWith('owner.');
}

export function getStoreUrl(): string {
  const env = getViteEnv();
  const configured = normalizeOriginUrl(env.VITE_STORE_URL);
  if (configured) return configured;

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port } = window.location;
    if (isAdminHostname(hostname)) {
      const storeHost = hostname.replace(/^(admin|dashboard|owner)\./i, 'www.');
      const portSuffix = port ? `:${port}` : '';
      return `${protocol}//${storeHost}${portSuffix}`;
    }
    return window.location.origin;
  }
  return '/';
}

export function getAdminUrl(): string {
  const env = getViteEnv();
  const configured = normalizeOriginUrl(env.VITE_ADMIN_URL);
  if (configured) return configured;

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port } = window.location;
    if (isAdminHostname(hostname)) {
      return window.location.origin;
    }
    // Single-host preview/dev fallback route served by Express as the standalone Admin HTML entry
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.run.app') || hostname.endsWith('.ai.studio')) {
      const portSuffix = port ? `:${port}` : '';
      return `${protocol}//${hostname}${portSuffix}/admin-app/`;
    }
    const baseHost = hostname.replace(/^www\./i, '');
    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//admin.${baseHost}${portSuffix}`;
  }
  return '/admin-app/';
}

export function getConfiguredAdminExternalUrl(): string {
  const env = getViteEnv();
  return normalizeOriginUrl(env.VITE_ADMIN_URL);
}

export function getConfiguredStoreExternalUrl(): string {
  const env = getViteEnv();
  return normalizeOriginUrl(env.VITE_STORE_URL);
}
