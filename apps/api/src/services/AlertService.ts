import {Prisma} from '@plunk/db';
import type {AlertEvent, AlertRule} from '@plunk/db';
import {providerGroup} from '@plunk/shared';
import signale from 'signale';

import {ADMIN_URI} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {type AlertNotification, deliverSafe} from './AlertChannelService.js';
import {BOUNCE_LIMIT, COMPLAINT_LIMIT, MIN_SAMPLE} from './admin/rates.js';

// ---------------------------------------------------------------- built-in rules (data, not code)

export interface BuiltInRule {
  key: string;
  name: string;
  scope: string;
  metric: string;
  providerGroup?: string | null;
  operator?: 'gt' | 'lt';
  threshold: number;
  windowMinutes?: number;
  minSample?: number;
  severity?: 'WARNING' | 'CRITICAL';
  cooldownMinutes?: number;
}

// Thresholds mirror services/admin/rates.ts: warn at half the limit, critical at the limit.
export const BUILT_IN_RULES: BuiltInRule[] = [
  {key: 'bounce.global.warn', name: 'Bounce rate high (all mail)', scope: 'global', metric: 'bounce_rate', threshold: BOUNCE_LIMIT / 2, minSample: MIN_SAMPLE},
  {key: 'bounce.global.crit', name: 'Bounce rate critical (all mail)', scope: 'global', metric: 'bounce_rate', threshold: BOUNCE_LIMIT, minSample: MIN_SAMPLE, severity: 'CRITICAL', cooldownMinutes: 30},
  {key: 'bounce.project.warn', name: 'Customer bounce rate high', scope: 'project', metric: 'bounce_rate', threshold: BOUNCE_LIMIT / 2, minSample: MIN_SAMPLE},
  {key: 'bounce.project.crit', name: 'Customer bounce rate critical', scope: 'project', metric: 'bounce_rate', threshold: BOUNCE_LIMIT, minSample: MIN_SAMPLE, severity: 'CRITICAL', cooldownMinutes: 30},
  {key: 'complaint.project.warn', name: 'Customer complaint rate high', scope: 'project', metric: 'complaint_rate', threshold: COMPLAINT_LIMIT / 2, minSample: MIN_SAMPLE},
  {key: 'complaint.project.crit', name: 'Customer complaint rate critical', scope: 'project', metric: 'complaint_rate', threshold: COMPLAINT_LIMIT, minSample: MIN_SAMPLE, severity: 'CRITICAL', cooldownMinutes: 30},
  {key: 'complaint.global.crit', name: 'Complaint rate critical (all mail)', scope: 'global', metric: 'complaint_rate', threshold: COMPLAINT_LIMIT, minSample: MIN_SAMPLE, severity: 'CRITICAL', cooldownMinutes: 30},
  {key: 'hard-bounce.provider', name: 'Hard bounces high at a mailbox provider', scope: 'provider', metric: 'hard_bounce_rate', threshold: BOUNCE_LIMIT, minSample: MIN_SAMPLE},
  {key: 'delivery.provider', name: 'Delivery rate low at a mailbox provider', scope: 'provider', metric: 'delivery_rate', operator: 'lt', threshold: 90, minSample: MIN_SAMPLE},
  {key: 'deferral-spike.provider', name: 'Deferrals spiking at a mailbox provider', scope: 'provider', metric: 'deferral_spike', threshold: 4, windowMinutes: 30, minSample: 50},
  {key: 'policy-block.ip', name: 'Policy blocks high on an IP', scope: 'ip', metric: 'policy_block_rate', threshold: BOUNCE_LIMIT, minSample: MIN_SAMPLE},
  {key: 'bounce.domain', name: 'Sending domain bounce rate high', scope: 'domain', metric: 'bounce_rate', threshold: BOUNCE_LIMIT, minSample: MIN_SAMPLE},
  {key: 'volume-drop.project', name: 'Customer volume dropped', scope: 'project', metric: 'volume_drop', operator: 'lt', threshold: 30, minSample: 200},
  {key: 'blocklisted.ip', name: 'IP is on a blocklist', scope: 'ip', metric: 'blocklisted', threshold: 0, minSample: 1, severity: 'CRITICAL', cooldownMinutes: 120},
  {key: 'blocklisted.domain', name: 'Sending domain is on a blocklist', scope: 'domain', metric: 'blocklisted', threshold: 0, minSample: 1, severity: 'CRITICAL', cooldownMinutes: 120},
];

/** Create missing built-in rules. Existing ones (including operator tuning) are left untouched. */
export async function ensureBuiltInRules(): Promise<number> {
  const have = new Set(
    (await prisma.alertRule.findMany({where: {key: {in: BUILT_IN_RULES.map(r => r.key)}}, select: {key: true}})).map(
      r => r.key,
    ),
  );
  const missing = BUILT_IN_RULES.filter(r => !have.has(r.key));
  for (const r of missing) {
    await prisma.alertRule
      .create({
        data: {
          key: r.key,
          name: r.name,
          builtIn: true,
          scope: r.scope,
          metric: r.metric,
          providerGroup: r.providerGroup ?? null,
          operator: r.operator ?? 'gt',
          threshold: r.threshold,
          windowMinutes: r.windowMinutes ?? 60,
          minSample: r.minSample ?? 50,
          severity: r.severity ?? 'WARNING',
          cooldownMinutes: r.cooldownMinutes ?? 60,
        },
      })
      .catch(() => undefined); // a concurrent worker created it
  }
  return missing.length;
}

// ---------------------------------------------------------------- metric math

export interface WindowCounts {
  delivered: number;
  hard: number;
  policy: number;
  soft: number;
  complaints: number;
  prevDelivered: number;
  prevHard: number;
  prevPolicy: number;
  prevSoft: number;
}

export const emptyWindow = (): WindowCounts => ({
  delivered: 0,
  hard: 0,
  policy: 0,
  soft: 0,
  complaints: 0,
  prevDelivered: 0,
  prevHard: 0,
  prevPolicy: 0,
  prevSoft: 0,
});

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10000) / 100 : null);

/**
 * The metric value for one subject and how many events back it (the minSample basis).
 * value is null when the metric cannot be computed (no denominator).
 */
export function computeMetric(metric: string, c: WindowCounts): {value: number | null; sample: number} {
  const final = c.delivered + c.hard + c.policy;
  const prevFinal = c.prevDelivered + c.prevHard + c.prevPolicy;
  switch (metric) {
    case 'hard_bounce_rate':
      return {value: pct(c.hard, final), sample: final};
    case 'policy_block_rate':
      return {value: pct(c.policy, final), sample: final};
    case 'bounce_rate':
      return {value: pct(c.hard + c.policy, final), sample: final};
    case 'deferral_rate':
      return {value: pct(c.soft, final + c.soft), sample: final + c.soft};
    case 'complaint_rate':
      return {value: pct(c.complaints, c.delivered), sample: final};
    case 'delivery_rate':
      return {value: pct(c.delivered, final), sample: final};
    case 'deferral_spike':
      // Deferrals as a multiple of the previous equal window (a quiet previous window counts as one).
      return {value: Math.round((c.soft / Math.max(c.prevSoft, 1)) * 100) / 100, sample: c.soft};
    case 'volume_drop':
      // Final outcomes now as a percent of the previous window; needs a real previous window.
      return {value: pct(final, prevFinal), sample: prevFinal};
    default:
      return {value: null, sample: 0};
  }
}

export const isBreach = (value: number, operator: string, threshold: number) =>
  operator === 'lt' ? value < threshold : value > threshold;

// ---------------------------------------------------------------- explanations (small, local)

interface Explained {
  explanation: string;
  cause: string;
  step: string;
}

const EXACT: Record<string, Explained> = {
  '5.1.1': {explanation: 'Recipient address does not exist', cause: 'Stale, mistyped or purchased addresses', step: 'Suppress these addresses and clean the list at the source'},
  '5.2.2': {explanation: 'Recipient mailbox is full', cause: 'Inactive recipients', step: 'Stop mailing addresses that keep returning this; it is usually safe to suppress after a few'},
  '4.2.2': {explanation: 'Recipient mailbox is full (temporary)', cause: 'Inactive recipients', step: 'Retries will usually resolve it; suppress repeat offenders'},
  '5.7.26': {explanation: 'Message failed sender authentication', cause: 'SPF or DKIM is missing or misaligned with the From domain', step: 'Check SPF, DKIM and DMARC alignment for the sending domain'},
  '4.7.650': {explanation: 'Outlook is rate limiting this sender or IP', cause: 'Volume or reputation on the sending IP is low or ramping too fast', step: 'Slow the send rate to Outlook and check the IP in SNDS'},
};

const BY_CLASS: Record<string, Explained> = {
  '4.7': {explanation: 'Temporarily deferred for policy or rate reasons', cause: 'The provider is throttling this sender or IP', step: 'Lower the send rate to that provider; retries continue automatically'},
  '5.7': {explanation: 'Rejected by policy', cause: 'Sender reputation, a blocklist listing or failed authentication', step: 'Check blocklists, SPF/DKIM/DMARC and recent complaint rates; pause that provider if it keeps rising'},
  '5.1': {explanation: 'Bad destination address', cause: 'Unknown user or domain', step: 'Suppress the address'},
  '5.2': {explanation: 'Mailbox problem', cause: 'Mailbox full, disabled or not accepting mail', step: 'Suppress addresses that repeat'},
  '4.2': {explanation: 'Temporary mailbox problem', cause: 'Mailbox busy or full', step: 'Retries usually resolve it'},
  '5.4': {explanation: 'Routing or DNS failure', cause: 'The recipient domain has no working mail server', step: 'Suppress the domain’s addresses'},
};

export function explainCode(code: string): Explained | null {
  const m = code.match(/^(\d)\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  return EXACT[code] ?? BY_CLASS[`${m[1]}.${m[2]}`] ?? null;
}

// ---------------------------------------------------------------- evaluation

const KEY_COLUMN: Record<string, string> = {
  project: '"projectId"',
  domain: '"fromDomain"',
  ip: '"egressSource"',
  pool: '"egressPool"',
};

interface SubjectResult {
  key: string;
  label: string;
  value: number;
  sample: number;
  detailsExtra?: Record<string, unknown>;
}

type Rule = AlertRule;

async function windowCounts(rule: Rule, now: Date): Promise<Map<string, WindowCounts>> {
  const needsPrev = rule.metric === 'deferral_spike' || rule.metric === 'volume_drop';
  const w = rule.windowMinutes * 60_000;
  const curStart = new Date(now.getTime() - w);
  const since = needsPrev ? new Date(now.getTime() - 2 * w) : curStart;
  const byRd = rule.scope === 'provider' || !!rule.providerGroup;
  const keyExpr = rule.scope === 'global' || rule.scope === 'provider' ? Prisma.raw(`'all'`) : Prisma.raw(KEY_COLUMN[rule.scope] ?? '"projectId"');
  const rdExpr = byRd ? Prisma.raw('"recipientDomain"') : Prisma.raw('NULL::text');
  const notNull = rule.scope === 'global' || rule.scope === 'provider' ? Prisma.empty : Prisma.sql`AND ${keyExpr} IS NOT NULL`;

  const rows = await prisma.$queryRaw<
    {key: string; rd: string | null; d: number; h: number; p: number; s: number; c: number; pd: number; ph: number; pp: number; ps: number}[]
  >(Prisma.sql`
    SELECT ${keyExpr} AS key, ${rdExpr} AS rd,
      COUNT(*) FILTER (WHERE "occurredAt" >= ${curStart} AND kind = 'DELIVERED')::int AS d,
      COUNT(*) FILTER (WHERE "occurredAt" >= ${curStart} AND kind = 'HARD')::int AS h,
      COUNT(*) FILTER (WHERE "occurredAt" >= ${curStart} AND kind = 'POLICY')::int AS p,
      COUNT(*) FILTER (WHERE "occurredAt" >= ${curStart} AND kind IN ('SOFT','QUOTA'))::int AS s,
      COUNT(*) FILTER (WHERE "occurredAt" >= ${curStart} AND kind = 'COMPLAINT')::int AS c,
      COUNT(*) FILTER (WHERE "occurredAt" < ${curStart} AND kind = 'DELIVERED')::int AS pd,
      COUNT(*) FILTER (WHERE "occurredAt" < ${curStart} AND kind = 'HARD')::int AS ph,
      COUNT(*) FILTER (WHERE "occurredAt" < ${curStart} AND kind = 'POLICY')::int AS pp,
      COUNT(*) FILTER (WHERE "occurredAt" < ${curStart} AND kind IN ('SOFT','QUOTA'))::int AS ps
    FROM mta_events
    WHERE "occurredAt" >= ${since} AND "occurredAt" < ${now} AND simulated = false ${notNull}
    GROUP BY 1, 2
  `);

  const out = new Map<string, WindowCounts>();
  for (const r of rows) {
    const group = byRd ? providerGroup(r.rd) : null;
    if (rule.providerGroup && group !== rule.providerGroup) continue;
    const key = rule.scope === 'provider' ? (group as string) : r.key;
    const acc = out.get(key) ?? emptyWindow();
    acc.delivered += r.d;
    acc.hard += r.h;
    acc.policy += r.p;
    acc.soft += r.s;
    acc.complaints += r.c;
    acc.prevDelivered += r.pd;
    acc.prevHard += r.ph;
    acc.prevPolicy += r.pp;
    acc.prevSoft += r.ps;
    out.set(key, acc);
  }
  return out;
}

async function projectNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.project.findMany({where: {id: {in: ids}}, select: {id: true, name: true}});
  return new Map(rows.map(r => [r.id, r.name]));
}

/** Subjects that currently breach this rule. */
export async function breachingSubjects(rule: Rule, now: Date): Promise<SubjectResult[]> {
  if (rule.metric === 'blocklisted') {
    if (rule.scope !== 'ip' && rule.scope !== 'domain') return [];
    const rows = await prisma.blocklistCheck.findMany({where: {subjectType: rule.scope, listed: true}});
    const by = new Map<string, string[]>();
    for (const r of rows) by.set(r.subject, [...(by.get(r.subject) ?? []), r.list]);
    return [...by].map(([key, lists]) => ({
      key,
      label: key,
      value: lists.length,
      sample: lists.length,
      detailsExtra: {lists},
    }));
  }

  const counts = await windowCounts(rule, now);
  const hits: SubjectResult[] = [];
  for (const [key, c] of counts) {
    const {value, sample} = computeMetric(rule.metric, c);
    if (value === null || sample < rule.minSample) continue;
    if (!isBreach(value, rule.operator, rule.threshold)) continue;
    hits.push({key, label: key, value, sample});
  }
  if (rule.scope === 'project' && hits.length) {
    const names = await projectNames(hits.map(h => h.key));
    for (const h of hits) h.label = names.get(h.key) ?? h.key;
  }
  if (rule.scope === 'global') for (const h of hits) h.label = 'All mail';
  return hits;
}

async function topReasons(rule: Rule, key: string, now: Date) {
  const since = new Date(now.getTime() - rule.windowMinutes * 60_000);
  const scopeFilter =
    rule.scope === 'global' || rule.scope === 'provider'
      ? Prisma.empty
      : Prisma.sql`AND ${Prisma.raw(KEY_COLUMN[rule.scope] ?? '"projectId"')} = ${key}`;
  const rows = await prisma.$queryRaw<{code: string; rd: string | null; n: number}[]>(Prisma.sql`
    SELECT COALESCE("enhancedCode", "smtpCode"::text, classification, 'unknown') AS code,
           "recipientDomain" AS rd, COUNT(*)::int AS n
    FROM mta_events
    WHERE "occurredAt" >= ${since} AND "occurredAt" < ${now} AND simulated = false
      AND kind IN ('HARD','POLICY','SOFT','QUOTA') ${scopeFilter}
    GROUP BY 1, 2
  `);
  const group = rule.scope === 'provider' ? key : rule.providerGroup;
  const totals = new Map<string, number>();
  for (const r of rows) {
    if (group && providerGroup(r.rd) !== group) continue;
    totals.set(r.code, (totals.get(r.code) ?? 0) + r.n);
  }
  return [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, count]) => ({code, count, explanation: explainCode(code)?.explanation ?? null}));
}

async function projectIdFor(rule: Rule, key: string): Promise<string | null> {
  if (rule.scope === 'project') return key;
  if (rule.scope === 'domain') {
    const d = await prisma.domain.findFirst({where: {domain: key}, select: {projectId: true}});
    return d?.projectId ?? null;
  }
  return null;
}

const adminBase: string = ADMIN_URI;

const METRIC_LABEL: Record<string, string> = {
  hard_bounce_rate: 'hard bounce rate',
  policy_block_rate: 'policy block rate',
  bounce_rate: 'bounce rate',
  deferral_rate: 'deferral rate',
  complaint_rate: 'complaint rate',
  delivery_rate: 'delivery rate',
  deferral_spike: 'deferral spike',
  volume_drop: 'volume vs previous window',
  blocklisted: 'blocklists listing it',
};

export function buildMessage(rule: Rule, s: {label: string; value: number; sample: number}): string {
  const unit = rule.metric === 'deferral_spike' ? '×' : rule.metric === 'blocklisted' ? '' : '%';
  const cmp = rule.operator === 'lt' ? 'below' : 'above';
  const where = rule.providerGroup ? ` to ${rule.providerGroup}` : '';
  return `${s.label}: ${METRIC_LABEL[rule.metric] ?? rule.metric}${where} is ${s.value}${unit}, ${cmp} ${rule.threshold}${unit} over the last ${rule.windowMinutes} min (${s.sample} events)`;
}

function notification(
  kind: AlertNotification['kind'],
  rule: Rule,
  event: Pick<AlertEvent, 'subjectLabel' | 'subjectType' | 'metricValue' | 'threshold' | 'message'>,
  details: {topReasons?: AlertNotification['topReasons']; likelyCause?: string | null; nextStep?: string | null} | null,
): AlertNotification {
  return {
    kind,
    severity: rule.severity,
    ruleName: rule.name,
    subjectLabel: event.subjectLabel,
    subjectType: event.subjectType,
    metric: rule.metric,
    metricValue: event.metricValue,
    threshold: event.threshold,
    operator: rule.operator === 'lt' ? 'lt' : 'gt',
    windowMinutes: rule.windowMinutes,
    message: event.message,
    topReasons: details?.topReasons ?? [],
    likelyCause: details?.likelyCause ?? null,
    nextStep: details?.nextStep ?? null,
    link: adminBase ? `${adminBase.replace(/\/$/, '')}/alerts` : null,
  };
}

async function notify(rule: Rule, n: AlertNotification): Promise<number> {
  const channels = await prisma.alertChannel.findMany({
    where: {enabled: true, ...(rule.channelIds.length ? {id: {in: rule.channelIds}} : {})},
  });
  let sent = 0;
  for (const channel of channels) {
    const res = await deliverSafe(channel, n);
    if (res.ok) sent += 1;
  }
  return sent;
}

export interface EvaluationResult {
  rules: number;
  opened: number;
  resolved: number;
  notified: number;
}

/** Apply one rule's current breaches to its stored events: open, refresh, renotify, resolve. */
export async function applyRule(rule: Rule, now: Date): Promise<Omit<EvaluationResult, 'rules'>> {
  const out = {opened: 0, resolved: 0, notified: 0};
  const breaches = new Map((await breachingSubjects(rule, now)).map(b => [b.key, b]));
  const open = await prisma.alertEvent.findMany({where: {ruleId: rule.id, status: 'FIRING'}});
  const openByKey = new Map(open.map(e => [e.subjectKey, e]));

  for (const [key, b] of breaches) {
    const message = buildMessage(rule, b);
    const existing = openByKey.get(key);
    if (!existing) {
      const reasons = rule.metric === 'blocklisted' ? [] : await topReasons(rule, key, now);
      const first = reasons[0] ? explainCode(reasons[0].code) : null;
      const details = {
        sample: b.sample,
        providerGroup: rule.scope === 'provider' ? key : (rule.providerGroup ?? null),
        topReasons: reasons,
        likelyCause: rule.metric === 'blocklisted' ? 'The address or domain is listed on a DNS blocklist' : (first?.cause ?? null),
        nextStep:
          rule.metric === 'blocklisted'
            ? 'Open the listing, fix the cause, and request delisting; pause sends from it meanwhile'
            : (first?.step ?? null),
        ...b.detailsExtra,
      };
      const event = await prisma.alertEvent.create({
        data: {
          ruleId: rule.id,
          status: 'FIRING',
          severity: rule.severity,
          subjectType: rule.scope,
          subjectKey: key,
          subjectLabel: b.label,
          projectId: await projectIdFor(rule, key),
          metricValue: b.value,
          threshold: rule.threshold,
          message,
          details: details as Prisma.InputJsonValue,
          firedAt: now,
        },
      });
      out.opened += 1;
      const sent = await notify(rule, notification('firing', rule, event, details));
      out.notified += sent;
      await prisma.alertEvent.update({where: {id: event.id}, data: {lastNotifiedAt: now}});
      continue;
    }

    const muted = existing.mutedUntil && existing.mutedUntil > now;
    const due =
      !existing.lastNotifiedAt || now.getTime() - existing.lastNotifiedAt.getTime() >= rule.cooldownMinutes * 60_000;
    let lastNotifiedAt = existing.lastNotifiedAt;
    if (!muted && due) {
      const details = existing.details as {topReasons?: AlertNotification['topReasons']; likelyCause?: string | null; nextStep?: string | null} | null;
      out.notified += await notify(rule, notification('firing', rule, {...existing, metricValue: b.value, message}, details));
      lastNotifiedAt = now;
    }
    await prisma.alertEvent.update({
      where: {id: existing.id},
      data: {metricValue: b.value, message, severity: rule.severity, threshold: rule.threshold, lastNotifiedAt},
    });
  }

  for (const e of open) {
    if (breaches.has(e.subjectKey)) continue;
    await prisma.alertEvent.update({where: {id: e.id}, data: {status: 'RESOLVED', resolvedAt: now}});
    out.resolved += 1;
    const muted = e.mutedUntil && e.mutedUntil > now;
    if (!muted) {
      const details = e.details as {topReasons?: AlertNotification['topReasons']} | null;
      out.notified += await notify(rule, notification('resolved', rule, {...e, message: `${e.subjectLabel} recovered: ${e.message}`}, details));
    }
  }
  return out;
}

/** Resolve (without notifying) the open events of a rule that was disabled. */
async function closeDisabled(now: Date): Promise<number> {
  const res = await prisma.alertEvent.updateMany({
    where: {status: 'FIRING', rule: {enabled: false}},
    data: {status: 'RESOLVED', resolvedAt: now},
  });
  return res.count;
}

let seeded = false;

export class AlertService {
  /** One evaluation pass over every enabled rule. Idempotent: a repeat run changes nothing unless the data did. */
  public static async evaluateAll(now = new Date()): Promise<EvaluationResult> {
    if (!seeded) {
      await ensureBuiltInRules();
      seeded = true;
    }
    const total: EvaluationResult = {rules: 0, opened: 0, resolved: await closeDisabled(now), notified: 0};
    const rules = await prisma.alertRule.findMany({where: {enabled: true}});
    for (const rule of rules) {
      try {
        const r = await applyRule(rule, now);
        total.rules += 1;
        total.opened += r.opened;
        total.resolved += r.resolved;
        total.notified += r.notified;
      } catch (error) {
        signale.error(`[ALERTS] Rule "${rule.name}" failed:`, error);
      }
    }
    return total;
  }

  /** Test hook: forget that built-ins were seeded. */
  public static resetSeedState() {
    seeded = false;
  }
}
