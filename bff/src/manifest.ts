/**
 * Generates the ReportPortal 5.15.6 REMOTE plugin manifest (`manifest.schema.json` v1.0).
 *
 * Exposes two native project-sidebar entries inside one manifest:
 * 1. `portfolio` (`menuOrder: 0`, `/portfolio/?embed=rp`) — Department-level Portfolio Overview.
 * 2. `project-quality` (`menuOrder: 5`, `/portfolio/?embed=rp&app=project`) — Single-project Quality Intelligence.
 *
 * ReportPortal renders REMOTE `projectPages` in a same-origin sandboxed iframe
 * (`allow-same-origin allow-scripts allow-popups`) with zero Java/PF4J code and zero Module Federation coupling.
 */

export interface RpRemotePluginManifest {
  $schema: string;
  manifestVersion: '1.0';
  id: string;
  name: string;
  version: string;
  description: string;
  group: 'other';
  developer: {
    name: string;
  };
  icon: {
    type: 'svg';
    content: string;
  };
  permissions: {
    scopes: string[];
  };
  baseUrl: string;
  modules: {
    projectPages: Array<{
      slug: string;
      name: string;
      title: string;
      menuOrder: number;
      url: string;
      icon: {
        type: 'svg';
        content: string;
      };
    }>;
  };
}

const PORTFOLIO_SIDEBAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none"><rect x="3" y="13" width="4" height="8" rx="1" fill="currentColor"/><rect x="10" y="8" width="4" height="13" rx="1" fill="currentColor"/><rect x="17" y="3" width="4" height="18" rx="1" fill="currentColor"/></svg>';

const PROJECT_QUALITY_SIDEBAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none"><path d="M4 17L9 11.5L13.5 14.5L20 7" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9" cy="11.5" r="1.8" fill="currentColor"/><circle cx="13.5" cy="14.5" r="1.8" fill="currentColor"/><circle cx="20" cy="7" r="1.8" fill="currentColor"/><path d="M4 20H20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/></svg>';

/**
 * Resolves `baseUrl` with no trailing slash to satisfy ReportPortal's `webUrl` schema pattern:
 * `^[Hh][Tt][Tt][Pp][Ss]?://.*[^/]$`.
 */
export function resolveManifestBaseUrl(publicUiUrl: string, requestOrigin?: string): string {
  const candidate = publicUiUrl.trim();
  if (/^https?:\/\//i.test(candidate)) {
    return new URL(candidate).origin;
  }
  if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
    return new URL(requestOrigin).origin;
  }
  return 'http://rp-2607.localhost:18080';
}

export function buildRpRemotePluginManifest(opts: {
  publicUiUrl: string;
  basePath?: string;
  requestOrigin?: string;
  version?: string;
}): RpRemotePluginManifest {
  const normalizedBase = `/${(opts.basePath ?? '/portfolio').replace(/^\/+|\/+$/g, '')}`;
  const baseUrl = resolveManifestBaseUrl(opts.publicUiUrl, opts.requestOrigin);
  const portfolioIcon = { type: 'svg' as const, content: PORTFOLIO_SIDEBAR_SVG };
  const projectIcon = { type: 'svg' as const, content: PROJECT_QUALITY_SIDEBAR_SVG };

  return {
    $schema: 'https://schema.reportportal.io/manifest.schema.json',
    manifestVersion: '1.0',
    id: 'portfolio-overview',
    name: 'Quality Intelligence',
    version: opts.version ?? '0.6.0-rc4',
    description: 'Portfolio Overview and Project Quality Intelligence (read-only same-origin Option B).',
    group: 'other',
    developer: {
      name: 'Post-Trade & Risk Technology',
    },
    icon: portfolioIcon,
    permissions: {
      scopes: [],
    },
    baseUrl,
    modules: {
      projectPages: [
        {
          slug: 'portfolio',
          name: 'Portfolio',
          title: 'Portfolio',
          menuOrder: 0,
          url: `${normalizedBase}/?embed=rp`,
          icon: portfolioIcon,
        },
        {
          slug: 'project-quality',
          name: 'Project Quality',
          title: 'Project Quality Intelligence',
          menuOrder: 5,
          url: `${normalizedBase}/?embed=rp&app=project`,
          icon: projectIcon,
        },
      ],
    },
  };
}
