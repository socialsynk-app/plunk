import type {AdminMtaIp, AdminMtaQueue, AdminMtaState, AdminMtaSuspension} from '@plunk/types';

import {MTA_CONTROL_TOKEN, MTA_CONTROL_URL} from '../app/constants.js';
import {ErrorCode, HttpException} from '../exceptions/index.js';

/**
 * The admin portal's window onto the MTA host. The browser never talks to the MTA: the API calls the
 * control dashboard (deploy/kumo/control/dashboard.py) over the private network with a bearer token,
 * and normalises its state. The token is never returned or logged.
 */

const TIMEOUT_MS = 8000;
const CACHE_MS = 5000;

type Json = Record<string, unknown>;

export class MtaUnreachable extends Error {}

const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A `{ok, data}` wrapper from the dashboard's `kumo_or_error`. */
const dataOf = (wrapped: unknown): unknown => {
  const w = obj(wrapped);
  return w.ok === true ? w.data : undefined;
};

/** Sum rows like {provider, pool, '@': 3} into a map keyed by one field. */
function sumBy(rows: unknown, field: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of arr(rows)) {
    const r = obj(row);
    const key = str(r[field]);
    const n = numOrNull(r['@']) ?? numOrNull(r.value);
    if (key && n !== null) out.set(key, (out.get(key) ?? 0) + n);
  }
  return out;
}

function scopeOf(e: Json): string {
  const parts = [
    str(e.tenant) && `tenant ${str(e.tenant)}`,
    str(e.campaign) && `stream ${str(e.campaign)}`,
    str(e.domain) && `domain ${str(e.domain)}`,
    str(e.name) && `queue ${str(e.name)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'everything';
}

/** Pure: dashboard `/api/state` JSON into the admin contract. Exported for tests. */
export function normaliseState(raw: unknown): AdminMtaState {
  const root = obj(raw);
  const desired = obj(root.desired);
  const kumo = obj(root.kumo);

  const readyQSuspensions = arr(dataOf(kumo.ready_q_suspensions)).map(obj);
  const suspendedQueues = readyQSuspensions.map(s => str(s.name) ?? '');

  const ips: AdminMtaIp[] = arr(desired.ips).map(item => {
    const ip = obj(item);
    const name = str(ip.name) ?? '';
    return {
      name,
      stream: str(ip.stream),
      pool: str(ip.pool),
      status: str(ip.status),
      address: str(ip.address),
      ehlo: str(ip.ehlo),
      warmupDay: numOrNull(ip.warmup_day),
      dailyCap: numOrNull(ip.cap),
      sentToday: numOrNull(ip.sent),
      suspended: suspendedQueues.some(q => q.startsWith(`${name}->`)),
    };
  });

  const suspensions: AdminMtaSuspension[] = [
    ...arr(dataOf(kumo.suspensions)).map(obj),
    ...readyQSuspensions,
  ].map(s => ({
    id: String(s.id ?? ''),
    scope: scopeOf(s),
    reason: str(s.reason) ?? '',
    expires: str(s.expires) ?? null,
  }));

  const metrics = obj(kumo.metrics);
  const queued = sumBy(metrics.queued_count_by_provider_and_pool, 'provider');
  // Cumulative since the MTA started: Kumo exposes no per-provider count of messages currently deferred.
  const deferred = sumBy(metrics.total_messages_transfail_by_provider_and_source, 'provider');
  const queues: AdminMtaQueue[] = [...new Set([...queued.keys(), ...deferred.keys()])]
    .map(provider => ({provider, queued: queued.get(provider) ?? 0, deferred: deferred.get(provider) ?? 0}))
    .sort((a, b) => b.queued - a.queued);

  return {reachable: true, error: null, ips, suspensions, queues};
}

const UNREACHABLE: AdminMtaState = {reachable: false, error: null, ips: [], suspensions: [], queues: []};

export class MtaService {
  private static cache: {at: number; state: AdminMtaState} | null = null;

  public static get configured(): boolean {
    return MTA_CONTROL_URL !== '';
  }

  /** Call the control dashboard. Errors never include the URL or the token. */
  private static async call(path: string, init: {method?: string; body?: unknown} = {}): Promise<unknown> {
    if (!this.configured) throw new MtaUnreachable('MTA_CONTROL_URL is not configured');

    let response: Response;
    try {
      response = await fetch(`${MTA_CONTROL_URL.replace(/\/$/, '')}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          ...(MTA_CONTROL_TOKEN ? {Authorization: `Bearer ${MTA_CONTROL_TOKEN}`} : {}),
          'X-Dashboard': '1',
          ...(init.body !== undefined ? {'Content-Type': 'application/json'} : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const code = (error as {cause?: {code?: string}}).cause?.code ?? (error as Error).name;
      throw new MtaUnreachable(`MTA control endpoint unreachable (${code})`);
    }

    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    if (!response.ok) {
      const message = str(obj(json).error) ?? `HTTP ${response.status}`;
      // 401/403 mean our token is wrong; anything else is the MTA refusing the action.
      if (response.status === 401 || response.status === 403) throw new MtaUnreachable('MTA control endpoint rejected the token');
      throw new HttpException(502, `MTA refused: ${message}`.slice(0, 300), ErrorCode.EXTERNAL_SERVICE_ERROR);
    }
    return json;
  }

  /** Never throws: an unreachable MTA is `reachable: false` with the reason. */
  public static async state(opts: {fresh?: boolean} = {}): Promise<AdminMtaState> {
    if (!this.configured) return {...UNREACHABLE, error: 'MTA control endpoint is not configured'};
    if (!opts.fresh && this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.state;
    try {
      const state = normaliseState(await this.call('/api/state'));
      this.cache = {at: Date.now(), state};
      return state;
    } catch (error) {
      this.cache = null;
      return {...UNREACHABLE, error: error instanceof MtaUnreachable ? error.message : 'MTA state could not be read'};
    }
  }

  private static async requireIp(name: string) {
    const state = await this.state({fresh: true});
    if (!state.reachable) throw new HttpException(503, state.error ?? 'MTA unreachable', ErrorCode.EXTERNAL_SERVICE_ERROR);
    const ip = state.ips.find(i => i.name === name);
    if (!ip) throw new HttpException(404, `No IP named ${name}`, ErrorCode.RESOURCE_NOT_FOUND);
    return ip;
  }

  private static async write(path: string, body: unknown, method = 'POST') {
    try {
      return await this.call(path, {method, body});
    } catch (error) {
      if (error instanceof MtaUnreachable) {
        throw new HttpException(503, error.message, ErrorCode.EXTERNAL_SERVICE_ERROR);
      }
      throw error;
    } finally {
      this.cache = null;
    }
  }

  /** Raw ready-queue names and suspension ids for an IP, read from the MTA's own state. */
  private static async queuesOf(ip: string) {
    const raw = obj(await this.call('/api/state'));
    const kumo = obj(raw.kumo);
    const states = obj(obj(dataOf(kumo.ready_queues)).states_by_ready_queue);
    const queues = Object.keys(states).filter(q => q.startsWith(`${ip}->`));
    const suspended = arr(dataOf(kumo.ready_q_suspensions))
      .map(obj)
      .filter(s => (str(s.name) ?? '').startsWith(`${ip}->`));
    return {queues, suspended};
  }

  /** Hold everything leaving through this IP: every ready queue it has. Mail stays queued. */
  public static async suspendIp(name: string, reason: string, durationMinutes = 60) {
    await this.requireIp(name);
    const {queues, suspended} = await this.queuesOf(name).catch(error => {
      throw new HttpException(503, error instanceof Error ? error.message : 'MTA unreachable', ErrorCode.EXTERNAL_SERVICE_ERROR);
    });
    const already = new Set(suspended.map(s => str(s.name)));
    const targets = queues.filter(q => !already.has(q));
    if (queues.length === 0) {
      throw new HttpException(
        409,
        `${name} has no active queues to suspend. Set its status to hold new mail instead.`,
        ErrorCode.CONFLICT,
      );
    }
    for (const queue of targets) {
      await this.write('/api/admin', {
        method: 'POST',
        path: '/api/admin/suspend-ready-q/v1',
        body: {name: queue, reason: reason.slice(0, 200), duration: `${durationMinutes}m`},
      });
    }
    return {suspended: targets.length, queues: targets.length + already.size};
  }

  public static async resumeIp(name: string) {
    await this.requireIp(name);
    const {suspended} = await this.queuesOf(name).catch(error => {
      throw new HttpException(503, error instanceof Error ? error.message : 'MTA unreachable', ErrorCode.EXTERNAL_SERVICE_ERROR);
    });
    for (const s of suspended) {
      await this.write('/api/admin', {
        method: 'DELETE',
        path: '/api/admin/suspend-ready-q/v1',
        body: {id: s.id},
      });
    }
    return {resumed: suspended.length};
  }

  /** Change an IP's status in desired.toml. The dashboard validates the value and re-renders the policy. */
  public static async setStatus(name: string, status: string) {
    await this.requireIp(name);
    return this.write('/api/ip', {name, status});
  }

  /** The warmup tick. A dry run reports what it would change and changes nothing. */
  public static async tick(dryRun: boolean) {
    return this.write('/api/tick', {dry_run: dryRun});
  }
}
