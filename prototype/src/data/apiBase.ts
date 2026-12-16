/**
 * Relocatable Portfolio BFF API base resolver.
 *
 * Keeps `/portfolio/api` as the default (matching production & unit tests) while automatically
 * resolving `/<basePath>/api` when the SPA is served under an isolated candidate path such as
 * `/portfolio-craft/` on the same ReportPortal origin.
 */
export function resolvePortfolioApiBase(pathname?: string): string {
  const path =
    typeof pathname === 'string'
      ? pathname
      : typeof window !== 'undefined' && typeof window.location?.pathname === 'string'
        ? window.location.pathname
        : '';
  const trimmed = path.replace(/\/+$/, '');
  if (!trimmed || trimmed === '/' || trimmed === '/index.html') return '/portfolio/api';
  const cleaned = trimmed.endsWith('/index.html') ? trimmed.slice(0, -'/index.html'.length) : trimmed;
  const firstSegment = cleaned.split('/').filter(Boolean)[0];
  if (!firstSegment || firstSegment === 'ui') return '/portfolio/api';
  return `/${firstSegment}/api`;
}
