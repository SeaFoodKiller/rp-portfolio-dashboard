/**
 * HTTP route, header, CSP, redirect, and log-redaction tests for the Portfolio BFF server.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parsePortfolioConfig } from '../config';
import { ReportPortalClient } from '../rpClient';
import { createPortfolioServer } from '../server';
import { PortfolioService } from '../service';
import { FakeReportPortalServer } from './fakeRpServer';

describe('Portfolio BFF HTTP server contract', () => {
  let fake: FakeReportPortalServer;
  let server: Server;
  let baseUrl: string;
  let staticDir: string;
  let logs: Record<string, unknown>[];

  beforeEach(async () => {
    staticDir = mkdtempSync(join(tmpdir(), 'rp-portfolio-static-'));
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
    writeFileSync(join(staticDir, 'assets', 'app.js'), 'console.log("ok");');

    fake = new FakeReportPortalServer();
    fake.addUser({
      token: 'secret-bearer-token-never-log',
      userId: 'mgr',
      userRole: 'USER',
      assignedProjects: { pilot_qa: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
    });
    fake.setLaunches('pilot_qa', []);
    await fake.start();

    const config = parsePortfolioConfig({
      department: 'Post-Trade',
      streams: [
        {
          id: 'ccd-regression-sit',
          project: 'pilot_qa',
          team: 'Clearing',
          name: 'CCD regression',
          environment: 'SIT',
          match: { 'pf.stream': 'ccd-regression', 'pf.env': 'sit' },
          allowedRunTypes: ['regression'],
        },
      ],
    });

    logs = [];
    const service = new PortfolioService({
      config,
      client: new ReportPortalClient({ upstreamOrigin: fake.origin, apiBasePath: '/api' }),
      rpPublicUiUrl: '/ui/',
      cacheTtlMs: 60_000,
    });
    server = createPortfolioServer({
      service,
      staticDir,
      rpPublicUiUrl: 'http://rp-2607.localhost:18080/ui/',
      logger: (e) => logs.push(e),
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fake.stop();
    rmSync(staticDir, { recursive: true, force: true });
  });

  it('redirects /portfolio to /portfolio/ and serves healthz without user or project data', async () => {
    const r = await fetch(`${baseUrl}/portfolio`, { redirect: 'manual' });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/portfolio/');

    const hz = await fetch(`${baseUrl}/portfolio/healthz`);
    expect(hz.status).toBe(200);
    expect(await hz.json()).toEqual({ status: 'ok' });
  });

  it('serves UI assets under /portfolio/ with SAMEORIGIN framing + CSP and keeps /portfolio/api/* separate from SPA fallback', async () => {
    const html = await fetch(`${baseUrl}/portfolio/`);
    expect(html.status).toBe(200);
    expect(html.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(html.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    expect(html.headers.get('x-frame-options')).toBe('SAMEORIGIN');

    const js = await fetch(`${baseUrl}/portfolio/assets/app.js`);
    expect(js.status).toBe(200);
    expect(await js.text()).toContain('console.log');

    const missingAsset = await fetch(`${baseUrl}/portfolio/assets/missing.js`);
    expect(missingAsset.status).toBe(404);

    const unknownApi = await fetch(`${baseUrl}/portfolio/api/does-not-exist`);
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.headers.get('content-type')).toContain('application/json');
    expect(unknownApi.headers.get('x-frame-options')).toBe('DENY');

    const post = await fetch(`${baseUrl}/portfolio/api/overview`, { method: 'POST' });
    expect(post.status).toBe(405);
  });

  it('serves a schema-compliant ReportPortal 5.15.6 REMOTE plugin manifest', async () => {
    const res = await fetch(`${baseUrl}/portfolio/rp-plugin-manifest.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const manifest = (await res.json()) as {
      $schema: string;
      manifestVersion: string;
      id: string;
      name: string;
      version: string;
      group: string;
      baseUrl: string;
      icon: { type: string; content: string };
      modules: { projectPages: Array<{ slug: string; name: string; menuOrder: number; url: string; icon: { type: string; content: string } }> };
    };
    expect(manifest.$schema).toBe('https://schema.reportportal.io/manifest.schema.json');
    expect(manifest.manifestVersion).toBe('1.0');
    expect(manifest.version).toBe('0.6.0-rc4');
    expect(manifest.id).toMatch(/^[a-z0-9-]+$/);
    expect(manifest.baseUrl).toBe('http://rp-2607.localhost:18080');
    expect(manifest.baseUrl).toMatch(/^[Hh][Tt][Tt][Pp][Ss]?:\/\/.*[^/]$/);
    expect(manifest.icon.type).toBe('svg');
    expect(manifest.icon.content).toMatch(/^<svg.*<\/svg>$/);
    expect(manifest.modules.projectPages).toHaveLength(2);
    expect(manifest.modules.projectPages[0].slug).toBe('portfolio');
    expect(manifest.modules.projectPages[0].menuOrder).toBe(0);
    expect(manifest.modules.projectPages[0].url).toBe('/portfolio/?embed=rp');
    expect(manifest.modules.projectPages[1].slug).toBe('project-quality');
    expect(manifest.modules.projectPages[1].menuOrder).toBe(5);
    expect(manifest.modules.projectPages[1].url).toBe('/portfolio/?embed=rp&app=project');
  });

  it('enforces Bearer auth, Cache-Control: private, no-store, and never logs Bearer tokens', async () => {
    const unauth = await fetch(`${baseUrl}/portfolio/api/overview`);
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('cache-control')).toBe('private, no-store');

    const ok = await fetch(`${baseUrl}/portfolio/api/overview?refresh=1`, {
      headers: { Authorization: 'Bearer secret-bearer-token-never-log' },
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(ok.headers.get('vary')).toBe('Authorization');
    const body = (await ok.json()) as { version: string; dataSource: string };
    expect(body.version).toBe('portfolio.v1');
    expect(body.dataSource).toBe('live');

    // Verify no secret leaked into logs
    expect(JSON.stringify(logs)).not.toContain('secret-bearer-token-never-log');
  });
});
