import {lookup as dnsLookup} from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import {isIP} from 'node:net';

import type {AlertChannel} from '@plunk/db';
import {isPlatformEmailEnabled, sendEmail} from '@plunk/email';
import signale from 'signale';

import {NODE_ENV} from '../app/constants.js';
import {BadRequest} from '../exceptions/index.js';

export interface AlertNotification {
  kind: 'firing' | 'resolved' | 'test';
  severity: 'WARNING' | 'CRITICAL';
  ruleName: string;
  subjectLabel: string;
  subjectType: string;
  metric: string;
  metricValue: number;
  threshold: number;
  operator: 'gt' | 'lt';
  windowMinutes: number;
  message: string;
  topReasons: {code: string; count: number; explanation: string | null}[];
  likelyCause: string | null;
  nextStep: string | null;
  /** Link to the admin portal alerts page; null when ADMIN_URI is not set. */
  link: string | null;
}

const TIMEOUT_MS = 5000;

// ---------------------------------------------------------------- SSRF guard

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses (v4 and v6). */
export function isPrivateAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a, b, c] = address.split('.').map(Number) as [number, number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (kind === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]!);
    if (lower === '::' || lower === '::1') return true;
    const first = parseInt(lower.split(':')[0] || '0', 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
  }
  return false;
}

/** Syntactic check, no network: protocol, no credentials, no private IP literal or localhost. */
export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequest('Enter a valid URL');
  }
  const dev = NODE_ENV === 'development';
  if (url.protocol !== 'https:' && !(dev && url.protocol === 'http:')) {
    throw new BadRequest('Only https URLs are allowed');
  }
  if (url.username || url.password) throw new BadRequest('URLs with credentials are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!dev) {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
      throw new BadRequest('That host is not allowed');
    }
    if (isPrivateAddress(host)) throw new BadRequest('That address is not allowed');
  }
  return url;
}

/** DNS lookup used for every connection, so a hostname that resolves to a private address is refused at connect time (no rebinding gap). */
function guardedLookup(hostname: string, options: {all?: boolean}, cb: (...args: unknown[]) => void) {
  dnsLookup(hostname, {all: true}, (err, addresses) => {
    if (err) return cb(err);
    if (NODE_ENV !== 'development' && addresses.some(a => isPrivateAddress(a.address))) {
      return cb(new Error('Host resolves to a private address'));
    }
    const first = addresses[0];
    if (!first) return cb(new Error('Host did not resolve'));
    return options.all ? cb(null, addresses) : cb(null, first.address, first.family);
  });
}

function postJson(url: URL, body: unknown): Promise<number> {
  const payload = JSON.stringify(body);
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(
      url,
      {
        method: 'POST',
        headers: {'content-type': 'application/json', 'content-length': Buffer.byteLength(payload)},
        timeout: TIMEOUT_MS,
        // No agent keep-alive and no redirect following: a 3xx is a failure, never a hop.
        agent: false,
        lookup: guardedLookup as never,
      },
      res => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}

// ---------------------------------------------------------------- masking

/** Scheme and host only for URLs, shortened local part for emails. Never the secret path. */
export function maskTarget(type: AlertChannel['type'], target: string): string {
  if (type === 'EMAIL') {
    const [local = '', domain = ''] = target.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  try {
    const url = new URL(target);
    return `${url.protocol}//${url.host}/…`;
  } catch {
    return '…';
  }
}

export function validateTarget(type: AlertChannel['type'], target: string): void {
  if (type === 'EMAIL') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) throw new BadRequest('Enter a valid email address');
    return;
  }
  assertPublicUrl(target);
}

// ---------------------------------------------------------------- payloads

const COLOR = {CRITICAL: 0xd92d20, WARNING: 0xf79009, RESOLVED: 0x12b76a} as const;
const colorOf = (n: AlertNotification) => (n.kind === 'resolved' ? COLOR.RESOLVED : COLOR[n.severity]);
const titleOf = (n: AlertNotification) =>
  n.kind === 'test'
    ? 'Test alert from Emailmile admin'
    : n.kind === 'resolved'
      ? `Resolved: ${n.ruleName} (${n.subjectLabel})`
      : `${n.severity === 'CRITICAL' ? 'Critical' : 'Warning'}: ${n.ruleName} (${n.subjectLabel})`;
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const reasonLines = (n: AlertNotification) =>
  n.topReasons.map(r => `${r.code} × ${r.count}${r.explanation ? `: ${r.explanation}` : ''}`).join('\n');

export function slackPayload(n: AlertNotification) {
  const fields = [
    {title: 'Subject', value: `${n.subjectLabel} (${n.subjectType})`, short: true},
    {title: 'Value', value: `${n.metricValue} (${n.operator === 'gt' ? '>' : '<'} ${n.threshold})`, short: true},
  ];
  if (n.topReasons.length) fields.push({title: 'Top reasons', value: reasonLines(n), short: false});
  if (n.likelyCause) fields.push({title: 'Likely cause', value: n.likelyCause, short: false});
  if (n.nextStep) fields.push({title: 'Next step', value: n.nextStep, short: false});
  return {
    attachments: [
      {
        color: hex(colorOf(n)),
        title: titleOf(n),
        title_link: n.link ?? undefined,
        text: n.message,
        fields,
        footer: n.link ? `View alerts: ${n.link}` : 'Emailmile admin',
      },
    ],
  };
}

export function discordPayload(n: AlertNotification) {
  const fields = [
    {name: 'Subject', value: `${n.subjectLabel} (${n.subjectType})`, inline: true},
    {name: 'Value', value: `${n.metricValue} (${n.operator === 'gt' ? '>' : '<'} ${n.threshold})`, inline: true},
  ];
  if (n.topReasons.length) fields.push({name: 'Top reasons', value: reasonLines(n).slice(0, 1000), inline: false});
  if (n.likelyCause) fields.push({name: 'Likely cause', value: n.likelyCause.slice(0, 1000), inline: false});
  if (n.nextStep) fields.push({name: 'Next step', value: n.nextStep.slice(0, 1000), inline: false});
  return {
    embeds: [
      {title: titleOf(n).slice(0, 250), description: n.message.slice(0, 2000), color: colorOf(n), url: n.link ?? undefined, fields},
    ],
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function emailParts(n: AlertNotification) {
  const body = `<h2>${esc(titleOf(n))}</h2><p>${esc(n.message)}</p>${
    n.topReasons.length ? `<pre>${esc(reasonLines(n))}</pre>` : ''
  }${n.likelyCause ? `<p><b>Likely cause:</b> ${esc(n.likelyCause)}</p>` : ''}${
    n.nextStep ? `<p><b>Next step:</b> ${esc(n.nextStep)}</p>` : ''
  }${n.link ? `<p><a href="${esc(n.link)}">Open alerts</a></p>` : ''}`;
  return {subject: `[${n.kind === 'resolved' ? 'RESOLVED' : n.severity}] ${titleOf(n)}`.slice(0, 200), body};
}

// ---------------------------------------------------------------- delivery

/** Send one notification to one channel. Throws on failure; the message never includes the target URL. */
export async function deliver(channel: Pick<AlertChannel, 'type' | 'target' | 'name'>, n: AlertNotification): Promise<void> {
  if (channel.type === 'EMAIL') {
    if (!isPlatformEmailEnabled()) throw new Error('Platform email is not configured (EMAILMILE_API_KEY, EMAILMILE_FROM_ADDRESS)');
    const {subject, body} = emailParts(n);
    await sendEmail({to: channel.target, from: (process.env.EMAILMILE_FROM_ADDRESS || process.env.PLUNK_FROM_ADDRESS) as string, subject, body});
    return;
  }
  const url = assertPublicUrl(channel.target);
  const payload =
    channel.type === 'SLACK' ? slackPayload(n) : channel.type === 'DISCORD' ? discordPayload(n) : {event: n};
  const status = await postJson(url, payload);
  if (status < 200 || status >= 300) throw new Error(`Channel responded with HTTP ${status}`);
}

/** deliver() that never throws: returns the failure reason instead. Safe to call from the evaluation loop. */
export async function deliverSafe(
  channel: Pick<AlertChannel, 'type' | 'target' | 'name' | 'id'>,
  n: AlertNotification,
): Promise<{ok: boolean; error?: string}> {
  try {
    await deliver(channel, n);
    return {ok: true};
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Send failed';
    signale.warn(`[ALERTS] Channel "${channel.name}" (${channel.type}) failed: ${msg}`);
    return {ok: false, error: msg};
  }
}
