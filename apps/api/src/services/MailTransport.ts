import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import https from 'node:https';

import signale from 'signale';

import {
  API_URI,
  KUMO_ADMIN_URL,
  KUMO_INJECT_CA_FILE,
  KUMO_INJECT_INSECURE_TLS,
  KUMO_INJECT_TOKEN,
  KUMO_INJECT_URL,
  MAIL_FROM_SUBDOMAIN,
  MAIL_TRANSPORT,
  TRACKING_SECRET,
} from '../app/constants.js';
import {htmlToPlainText} from '../utils/mime.js';

import type {BillingPlan} from './BillingLimitService.js';
import {senderOneClickUrl} from './EmailHeaderService.js';
import {assembleRawMessage, sendRawEmail, type SendRawEmailParams} from './SESService.js';
import {applyTracking, trackingToken, unsubscribeLocalPart} from './TrackingService.js';

export type KumoCampaign = 'marketing' | 'transactional';

export interface DeliverEmailParams extends SendRawEmailParams {
  /** Project id. Kumo reads this as the tenant and never sees a pool name. */
  tenant: string;
  /** Headless mail uses the marketing pool. Callers map that before this is called. */
  campaign: KumoCampaign;
  /** Set for a real Email row. Absent for a test send, which has no row to update. */
  plunkEmailId?: string;
  /** Billing plan, when billing is on. Kumo picks the plan's pool. Absent uses Kumo's defaults. */
  plan?: BillingPlan;
}

/**
 * SES MIME is bare LF. Kumo's HTTP inject does not run the line-ending fix, so the
 * Kumo path converts here and the SES bytes stay as the MIME tests assert them.
 */
export function toCrlf(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
}

export function kumoMessageId(plunkEmailId?: string): string {
  return plunkEmailId ? `kumo:${plunkEmailId}` : `kumo:test-${randomUUID()}`;
}

/** `<id@sender domain>`. The email id keeps it unique and lets a reply be matched to its email. */
export function rfcMessageId(fromEmail: string, plunkEmailId?: string): string {
  const at = fromEmail.lastIndexOf('@');
  const domain = (at === -1 ? '' : fromEmail.slice(at + 1).trim()) || 'localhost';
  return `<${plunkEmailId ?? randomUUID()}@${domain}>`;
}

/** Envelope sender for the Kumo path. SES keeps using the From address as Source. */
export function kumoEnvelopeSender(fromEmail: string): string {
  const at = fromEmail.lastIndexOf('@');
  const domain = at === -1 ? '' : fromEmail.slice(at + 1).trim();
  if (!domain) {
    throw new Error('Kumo inject requires a From address with a domain');
  }
  return `bounces@${MAIL_FROM_SUBDOMAIN}.${domain}`;
}

/**
 * `mailto:` for List-Unsubscribe on the Kumo path: `unsub+<signed email id>@` the MAIL FROM
 * host. That host's MX is Kumo, which hands the message to `/webhooks/kumo/unsubscribe`.
 * Undefined when there is no secret to sign with or the id is not a UUID.
 */
export function kumoUnsubscribeMailto(fromEmail: string, plunkEmailId: string): string | undefined {
  const local = TRACKING_SECRET ? unsubscribeLocalPart(TRACKING_SECRET, plunkEmailId) : null;
  if (!local) {
    return undefined;
  }
  const envelope = kumoEnvelopeSender(fromEmail);
  return `mailto:${local}${envelope.slice(envelope.indexOf('@'))}`;
}

let cachedCa: Buffer | undefined;

/**
 * TLS options for inject. A configured CA file pins trust to that CA. Without one the
 * system store is used, so a self-signed listener fails closed unless
 * KUMO_INJECT_INSECURE_TLS is set for local development.
 */
function tlsOptions(): {ca?: Buffer; rejectUnauthorized: boolean} {
  if (KUMO_INJECT_CA_FILE) {
    cachedCa ??= readFileSync(KUMO_INJECT_CA_FILE);
    return {ca: cachedCa, rejectUnauthorized: true};
  }
  return {rejectUnauthorized: !KUMO_INJECT_INSECURE_TLS};
}

function authHeaders(): Record<string, string> {
  return KUMO_INJECT_TOKEN ? {Authorization: `Bearer ${KUMO_INJECT_TOKEN}`} : {};
}

/** HTTP errors that mean the request can never succeed as sent. Everything else is retried. */
export class PermanentSendError extends Error {
  public readonly permanent = true;
}

function postJson(url: string, body: string, timeoutMs: number): Promise<{status: number; text: string}> {
  const parsed = new URL(url);
  const lib = parsed.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          ...authHeaders(),
        },
        ...tlsOptions(),
        timeout: timeoutMs,
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8')});
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Kumo inject timed out')));
    req.end(body);
  });
}

/**
 * Hand one message to the configured transport.
 *
 * `messageId` for Kumo is `kumo:<email id>`. Inject returns success and failure counts
 * and no message id. The webhook finds the row by `plunk_email_id`, which is the row
 * that already exists before inject.
 */
export async function deliverEmail(params: DeliverEmailParams): Promise<{messageId: string}> {
  if (MAIL_TRANSPORT !== 'kumo') {
    return sendRawEmail(params);
  }

  if (!KUMO_INJECT_URL) {
    throw new Error('KUMO_INJECT_URL is not set');
  }

  // SES tracks through its configuration set. Here Plunk does it, before the MIME is
  // built, so the body is final and DKIM covers the rewritten links.
  const tracked =
    params.tracking && params.plunkEmailId && TRACKING_SECRET
      ? {
          ...params,
          content: {
            ...params.content,
            // Plain text is derived from the untracked HTML so it shows the real links.
            text: params.content.text ?? htmlToPlainText(params.content.html),
            html: applyTracking({
              html: params.content.html,
              emailId: params.plunkEmailId,
              apiUri: API_URI,
              secret: TRACKING_SECRET,
              oneClickUrl: senderOneClickUrl(params.content.html),
            }),
          },
        }
      : params;

  // A DSN or ARF report quotes the original headers but not Kumo's metadata. This
  // signed reference lets the log hook map an out-of-band bounce or a complaint back
  // to its email. It is the same token as the tracking routes, so it cannot be forged.
  const extra: Record<string, string> = {...(tracked.headers ?? {})};
  if (params.plunkEmailId && TRACKING_SECRET) {
    extra['X-Plunk-Ref'] = trackingToken(TRACKING_SECRET, params.plunkEmailId);
  }
  // SES adds Date and Message-ID itself. Kumo sends the bytes as given, and mail
  // without either header scores as spam, so the Kumo path adds both.
  const present = new Set(Object.keys(extra).map(key => key.toLowerCase()));
  if (!present.has('date')) {
    extra.Date = new Date().toUTCString().replace(/GMT$/, '+0000');
  }
  if (!present.has('message-id')) {
    extra['Message-ID'] = rfcMessageId(params.from.email, params.plunkEmailId);
  }
  const referenced = {...tracked, headers: extra};

  const {rawMessage, destinations} = assembleRawMessage(referenced);
  if (destinations.length === 0) {
    throw new Error('Kumo inject requires a recipient');
  }

  const metadata: Record<string, string> = {
    tenant: params.tenant,
    campaign: params.campaign,
  };
  if (params.plunkEmailId) {
    metadata.plunk_email_id = params.plunkEmailId;
  }
  if (params.plan) {
    metadata.plan = params.plan;
  }

  const payload = JSON.stringify({
    envelope_sender: kumoEnvelopeSender(params.from.email),
    content: toCrlf(rawMessage),
    recipients: destinations.map(email => ({email, metadata})),
    trace_headers: {
      received_header: false,
      supplemental_header: false,
    },
    // Customer copy can contain `{{`. Static keeps Kumo from treating it as a template.
    template_dialect: 'Static',
  });

  const response = await postJson(KUMO_INJECT_URL, payload, 30_000);
  if (response.status < 200 || response.status >= 300) {
    const message = `Kumo inject failed (${response.status}): ${response.text.slice(0, 500)}`;
    // 400 and 422 are a message Kumo will never take. 401/403, 408, 429 and 5xx can clear
    // (a token rotation, a restart, back-pressure), so they are retried.
    if (response.status === 400 || response.status === 413 || response.status === 422) {
      throw new PermanentSendError(message);
    }
    throw new Error(message);
  }

  let parsed: {success_count?: number; fail_count?: number; errors?: string[]};
  try {
    parsed = JSON.parse(response.text) as {success_count?: number; fail_count?: number; errors?: string[]};
  } catch {
    throw new Error('Kumo inject returned a non-JSON body');
  }

  if ((parsed.success_count ?? 0) < 1 || (parsed.fail_count ?? 0) > 0) {
    const detail = parsed.errors?.join('; ') || response.text.slice(0, 500);
    throw new Error(`Kumo inject accepted no recipients: ${detail}`);
  }

  return {messageId: kumoMessageId(params.plunkEmailId)};
}

/**
 * Any HTTP response means the inject listener is up. A connection error is logged
 * and the process keeps starting: mail fails at send time until the MTA is reachable.
 */
export async function probeKumoInject(): Promise<void> {
  if (!KUMO_INJECT_URL) {
    signale.error('[KUMO] KUMO_INJECT_URL is not set. Mail will fail until it is.');
    return;
  }

  const parsed = new URL(KUMO_INJECT_URL);
  const lib = parsed.protocol === 'https:' ? https : http;

  await new Promise<void>(resolve => {
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: authHeaders(),
        ...tlsOptions(),
        timeout: 5_000,
      },
      res => {
        res.resume();
        signale.success(`[KUMO] Inject listener answered ${res.statusCode ?? 0} at ${parsed.host}`);
        resolve();
      },
    );
    req.on('error', error => {
      signale.error(`[KUMO] Inject listener at ${parsed.host} is not reachable:`, error);
      resolve();
    });
    req.on('timeout', () => {
      req.destroy();
      signale.error(`[KUMO] Inject listener at ${parsed.host} did not answer within 5s`);
      resolve();
    });
    req.end();
  });
}

export interface MtaPurgeOptions {
  /** Kumo campaign meta to match. Omitted matches both streams. */
  campaign?: KumoCampaign;
  /**
   * How long the directive keeps bouncing new injects that match. A disabled project
   * gets the Kumo default of five minutes. A cancelled campaign gets one second so the
   * project's next send is not caught by it.
   */
  duration?: string;
}

/**
 * Bounce messages Kumo still holds for one tenant (project), through the admin API.
 * Used when a project is disabled or a campaign is cancelled: mail already handed to
 * Kumo would otherwise keep going out and keep hurting the IPs. Kumo logs each one as
 * AdminBounce, which the log hook turns into FAILED. Best effort: a failure is logged
 * and the disable or cancel still stands.
 */
export async function purgeTenantFromMta(tenant: string, reason: string, options: MtaPurgeOptions = {}): Promise<void> {
  if (MAIL_TRANSPORT !== 'kumo' || !KUMO_ADMIN_URL) {
    return;
  }
  const scope = options.campaign ? `${tenant}/${options.campaign}` : tenant;
  try {
    const body = JSON.stringify({
      tenant,
      ...(options.campaign ? {campaign: options.campaign} : {}),
      ...(options.duration ? {duration: options.duration} : {}),
      reason: `Plunk: ${reason}`,
    });
    const response = await postJson(`${KUMO_ADMIN_URL.replace(/\/$/, '')}/api/admin/bounce/v1`, body, 10_000);
    if (response.status < 200 || response.status >= 300) {
      signale.error(`[KUMO] Admin bounce for ${scope} failed (${response.status}): ${response.text.slice(0, 300)}`);
      return;
    }
    signale.info(`[KUMO] Admin bounce issued for ${scope}: ${response.text.slice(0, 300)}`);
  } catch (error) {
    signale.error(`[KUMO] Admin bounce for ${scope} failed:`, error);
  }
}
