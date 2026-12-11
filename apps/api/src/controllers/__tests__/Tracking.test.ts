import type {Request, Response} from 'express';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {EmailStatus} from '@plunk/db';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {
  applyTracking,
  clickUrl,
  isAutomatedFetch,
  openPixelUrl,
  trackingToken,
  verifyClick,
  verifyTrackingToken,
} from '../../services/TrackingService';
import {Tracking} from '../Tracking';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../app/constants.js')>();
  return {...actual, TRACKING_SECRET: 'tracking-secret'};
});

const SECRET = 'tracking-secret';
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('TrackingService', () => {
  it('round-trips a token and rejects an edited id or signature', () => {
    const token = trackingToken(SECRET, 'email-1');
    expect(verifyTrackingToken(SECRET, token)).toBe('email-1');
    expect(verifyTrackingToken(SECRET, token.replace('email-1', 'email-2'))).toBeNull();
    expect(verifyTrackingToken(SECRET, `${token}x`)).toBeNull();
    expect(verifyTrackingToken('other-secret', token)).toBeNull();
    expect(verifyTrackingToken(SECRET, 'no-dot')).toBeNull();
  });

  it('signs a click for one url only', () => {
    const url = new URL(clickUrl('https://api.test/', SECRET, 'email-1', 'https://example.com/a?b=1&c=2'));
    expect(url.pathname).toBe(`/t/c/${trackingToken(SECRET, 'email-1')}`);
    const target = url.searchParams.get('u')!;
    const sig = url.searchParams.get('s')!;
    expect(target).toBe('https://example.com/a?b=1&c=2');
    expect(verifyClick(SECRET, 'email-1', target, sig)).toBe(true);
    expect(verifyClick(SECRET, 'email-1', 'https://evil.test/', sig)).toBe(false);
    expect(verifyClick(SECRET, 'email-2', target, sig)).toBe(false);
  });

  it('wraps http links, leaves list management, mailto and opted-out links, and adds the pixel', () => {
    const html = [
      '<html><body>',
      '<a href="https://example.com/a?x=1&amp;y=2">a</a>',
      '<a href="mailto:hi@example.com">m</a>',
      '<a href="#top">t</a>',
      '<a href="https://app.test/unsubscribe/abc">u</a>',
      '<a data-plunk-no-track href="https://example.com/raw">r</a>',
      '<a href="https://one.click/u">o</a>',
      '</body></html>',
    ].join('');

    const out = applyTracking({html, emailId: 'email-1', apiUri: 'https://api.test', secret: SECRET, oneClickUrl: 'https://one.click/u'});

    expect(out).toContain('https://api.test/t/c/');
    expect(out).toContain('u=https%3A%2F%2Fexample.com%2Fa%3Fx%3D1%26y%3D2');
    expect(out).toContain('href="mailto:hi@example.com"');
    expect(out).toContain('href="#top"');
    expect(out).toContain('href="https://app.test/unsubscribe/abc"');
    expect(out).toContain('href="https://example.com/raw"');
    expect(out).toContain('href="https://one.click/u"');
    expect(out).toContain(`src="${openPixelUrl('https://api.test', SECRET, 'email-1')}"`);
    expect(out.indexOf('/t/o/')).toBeLessThan(out.indexOf('</body>'));
  });

  it('treats scanner user agents as automated and browsers and mail-provider proxies as a person', () => {
    expect(isAutomatedFetch(undefined)).toBe(true);
    expect(isAutomatedFetch('Mozilla/5.0 (compatible; Barracuda Sentinel)')).toBe(true);
    expect(isAutomatedFetch('Mozilla/5.0 (compatible; Microsoft Office link preview)')).toBe(true);
    expect(isAutomatedFetch(BROWSER)).toBe(false);
    expect(isAutomatedFetch('Mozilla/5.0')).toBe(false);
    expect(isAutomatedFetch('Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)')).toBe(false);
    expect(isAutomatedFetch('YahooMailProxy; https://help.yahoo.com/kb/yahoo-mail-proxy-SLN28749.html')).toBe(false);
  });
});

describe('Tracking routes', () => {
  const prisma = getPrismaClient();
  let emailId: string;

  beforeEach(async () => {
    const {project} = await factories.createUserWithProject();
    const contact = await factories.createContact({projectId: project.id});
    const email = await factories.createEmail(project.id, contact.id, {status: EmailStatus.DELIVERED});
    await prisma.email.update({where: {id: email.id}, data: {sentAt: new Date()}});
    emailId = email.id;
  });

  function call(token: string, userAgent: string | undefined, query: Record<string, string> = {}) {
    const captured: {status?: number; headers: Record<string, string>; body?: unknown; redirect?: string} = {headers: {}};
    const res = {
      set(headers: Record<string, string>) {
        Object.assign(captured.headers, headers);
        return this;
      },
      status(code: number) {
        captured.status = code;
        return this;
      },
      type() {
        return this;
      },
      end(body: unknown) {
        captured.body = body;
        return this;
      },
      send(body: unknown) {
        captured.body = body;
        return this;
      },
      redirect(code: number, url: string) {
        captured.status = code;
        captured.redirect = url;
      },
    } as unknown as Response;
    const req = {
      params: {token},
      query,
      header: (name: string) => (name.toLowerCase() === 'user-agent' ? userAgent : undefined),
    } as unknown as Request;
    return {req, res, captured};
  }

  async function settle(check: () => Promise<boolean>) {
    for (let i = 0; i < 50; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }

  it('serves the pixel and records a browser open once per fetch', async () => {
    const {req, res, captured} = call(trackingToken(SECRET, emailId), BROWSER);
    new Tracking().open(req, res);

    expect(captured.status).toBe(200);
    expect(captured.headers['Content-Type']).toBe('image/gif');
    await settle(async () => (await prisma.email.findUnique({where: {id: emailId}}))?.opens === 1);

    const email = await prisma.email.findUniqueOrThrow({where: {id: emailId}});
    expect(email.opens).toBe(1);
    expect(email.openedAt).not.toBeNull();
    expect(email.status).toBe(EmailStatus.OPENED);
  });

  it('serves the pixel but records nothing for a scanner fetch or a forged token', async () => {
    const proxy = call(trackingToken(SECRET, emailId), 'Mozilla/5.0 (compatible; Barracuda Sentinel)');
    new Tracking().open(proxy.req, proxy.res);
    const forged = call(`${emailId}.forged`, BROWSER);
    new Tracking().open(forged.req, forged.res);

    expect(proxy.captured.status).toBe(200);
    expect(forged.captured.status).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect((await prisma.email.findUniqueOrThrow({where: {id: emailId}})).opens).toBe(0);
  });

  it('redirects a signed click and records it', async () => {
    const url = new URL(clickUrl('https://api.test', SECRET, emailId, 'https://example.com/landing'));
    const {req, res, captured} = call(url.pathname.split('/').pop()!, BROWSER, Object.fromEntries(url.searchParams));
    await new Tracking().click(req, res);

    expect(captured.status).toBe(302);
    expect(captured.redirect).toBe('https://example.com/landing');
    await settle(async () => (await prisma.email.findUnique({where: {id: emailId}}))?.clicks === 1);
    const email = await prisma.email.findUniqueOrThrow({where: {id: emailId}});
    expect(email.clicks).toBe(1);
    expect(email.status).toBe(EmailStatus.CLICKED);
  });

  it('refuses a click whose target was changed', async () => {
    const url = new URL(clickUrl('https://api.test', SECRET, emailId, 'https://example.com/landing'));
    const query = {...Object.fromEntries(url.searchParams), u: 'https://evil.test/'};
    const {req, res, captured} = call(url.pathname.split('/').pop()!, BROWSER, query);
    await new Tracking().click(req, res);

    expect(captured.status).toBe(400);
    expect(captured.redirect).toBeUndefined();
  });
});
