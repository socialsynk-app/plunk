import {providerGroup} from '@plunk/shared';
import type {AdminAskAnswer, DeliverabilityDimension, DeliverabilityRow} from '@plunk/types';

import {ANTHROPIC_API_KEY, ASK_MODEL} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {addCounts, emptyCounts, toStats} from './admin/rates.js';
import {MtaStatsService} from './MtaStatsService.js';
import {topFailureReasons} from './SharedReportService.js';

export const ASK_MAX_ROUNDS = 6;
export const ASK_MAX_TOKENS = 1024;
const API_URL = 'https://api.anthropic.com/v1/messages';

export const SYSTEM_PROMPT = [
  'You are the deliverability assistant inside an email platform admin portal.',
  'Answer only from the results of the tools you call. Never guess or use outside knowledge for numbers.',
  'Quote every number together with its date window (from and to) and the scope (project, domain or all).',
  'If a tool returns no data or the data needed is not available, say so plainly instead of estimating.',
  'You only see aggregates: counts, rates and reason codes. You cannot see recipients, subjects or message bodies.',
  'Be concise. Rates are fractions of final outcomes unless a field says otherwise.',
].join(' ');

const dateProp = {type: 'string', description: 'YYYY-MM-DD (UTC, inclusive)'};

export const TOOLS = [
  {
    name: 'deliverability_summary',
    description:
      'Totals, daily series and mailbox-provider-group breakdown (gmail, yahoo, microsoft, apple, aol, other) for a date range, optionally for one project and/or one sending domain.',
    input_schema: {
      type: 'object',
      properties: {from: dateProp, to: dateProp, projectId: {type: 'string'}, domain: {type: 'string'}},
      required: ['from', 'to'],
    },
  },
  {
    name: 'group_breakdown',
    description: 'Rows per project, domain, provider, ip or pool for a date range, busiest first (max 25).',
    input_schema: {
      type: 'object',
      properties: {
        dimension: {type: 'string', enum: ['project', 'domain', 'provider', 'ip', 'pool']},
        from: dateProp,
        to: dateProp,
      },
      required: ['dimension', 'from', 'to'],
    },
  },
  {
    name: 'project_lookup',
    description: 'Find projects (tenants) by name or id fragment. Returns id, name, plan and whether it is disabled.',
    input_schema: {type: 'object', properties: {query: {type: 'string'}}, required: ['query']},
  },
  {
    name: 'top_failure_reasons',
    description: 'Most common failure codes (enhanced SMTP code, else SMTP code, else classification) with counts.',
    input_schema: {
      type: 'object',
      properties: {from: dateProp, to: dateProp, projectId: {type: 'string'}},
      required: ['from', 'to'],
    },
  },
  {
    name: 'recent_alerts',
    description: 'The 20 most recent alerts (fired or resolved).',
    input_schema: {type: 'object', properties: {}},
  },
  {
    name: 'blocklist_status',
    description: 'Latest blocklist check results. Without a subject, only currently listed subjects are returned.',
    input_schema: {type: 'object', properties: {subject: {type: 'string', description: 'IP or domain'}}},
  },
] as const;

type Input = Record<string, unknown>;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi;
const FORBIDDEN_KEYS = new Set(['email', 'emails', 'recipient', 'recipients', 'subject', 'body', 'to', 'html', 'text']);

/** Belt and braces: drop recipient/subject/body style keys and mask email addresses in any string. */
export function scrub(v: unknown): unknown {
  if (typeof v === 'string') return v.replace(EMAIL_RE, '[redacted]');
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k.toLowerCase())) continue;
      out[k] = scrub(val);
    }
    return out;
  }
  return v;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

function window(input: Input): {from: string; to: string} {
  const to = str(input.to);
  const from = str(input.from);
  if (!from || !to || !DAY_RE.test(from) || !DAY_RE.test(to)) throw new Error('from and to must be YYYY-MM-DD');
  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (!(span >= 0) || span > 90) throw new Error('window must be 0 to 90 days');
  return {from, to};
}

const slim = (r: DeliverabilityRow) => ({key: r.key, label: r.label, counts: r.counts, rates: r.rates, health: r.health});

type Handlers = Record<string, (input: Input) => Promise<unknown>>;

export const HANDLERS: Handlers = {
  async deliverability_summary(input) {
    const w = window(input);
    const q = {...w, projectId: str(input.projectId), domain: str(input.domain)};
    const s = await MtaStatsService.summary(q);
    const groups = new Map<string, ReturnType<typeof emptyCounts>>();
    for (const p of s.providers) {
      const g = providerGroup(p.key);
      groups.set(g, addCounts(groups.get(g) ?? emptyCounts(), p.counts));
    }
    return {
      window: w,
      scope: {projectId: q.projectId ?? null, domain: q.domain ?? null},
      totals: s.totals,
      series: s.series,
      providerGroups: [...groups.entries()].map(([key, counts]) => ({key, ...toStats(counts)})),
    };
  },

  async group_breakdown(input) {
    const w = window(input);
    const dimension = str(input.dimension) as DeliverabilityDimension;
    if (!['project', 'domain', 'provider', 'ip', 'pool'].includes(dimension)) throw new Error('bad dimension');
    const rows = await MtaStatsService.groups(dimension, w);
    return {window: w, dimension, rows: rows.slice(0, 25).map(slim)};
  },

  async project_lookup(input) {
    const query = str(input.query, 100);
    if (!query) throw new Error('query is required');
    const projects = await prisma.project.findMany({
      where: {OR: [{id: query}, {name: {contains: query, mode: 'insensitive'}}]},
      select: {id: true, name: true, plan: true, disabled: true},
      take: 5,
    });
    return {projects};
  },

  async top_failure_reasons(input) {
    const w = window(input);
    const projectId = str(input.projectId);
    const to = new Date(`${w.to}T00:00:00.000Z`);
    const rows = await topFailureReasons(new Date(`${w.from}T00:00:00.000Z`), to, projectId, 10);
    return {window: w, projectId: projectId ?? null, reasons: rows.map(r => ({code: r.code, count: r.count}))};
  },

  async recent_alerts() {
    const events = await prisma.alertEvent.findMany({
      orderBy: {firedAt: 'desc'},
      take: 20,
      select: {
        severity: true,
        status: true,
        subjectType: true,
        subjectLabel: true,
        metricValue: true,
        threshold: true,
        message: true,
        firedAt: true,
        resolvedAt: true,
        rule: {select: {name: true, metric: true}},
      },
    });
    return {alerts: events.map(e => ({...e, rule: e.rule.name, metric: e.rule.metric}))};
  },

  async blocklist_status(input) {
    const subject = str(input.subject, 255);
    const rows = await prisma.blocklistCheck.findMany({
      where: subject ? {subject} : {listed: true},
      orderBy: {checkedAt: 'desc'},
      take: 50,
      select: {subjectType: true, subject: true, list: true, listed: true, error: true, checkedAt: true},
    });
    return {subject: subject ?? null, checks: rows};
  },
};

interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: Input;
  text?: string;
}
interface Message {
  role: 'user' | 'assistant';
  content: string | unknown[];
}

export class AskUnavailableError extends Error {}

export class AskService {
  public static configured(): boolean {
    return !!ANTHROPIC_API_KEY;
  }

  /** Tool-use loop. Aggregates only: tool names are logged, never inputs, results or the question. */
  public static async ask(question: string, opts: {apiKey?: string; model?: string} = {}): Promise<AdminAskAnswer> {
    const apiKey = opts.apiKey ?? ANTHROPIC_API_KEY;
    if (!apiKey) throw new AskUnavailableError('The Ask assistant is not configured. Set ANTHROPIC_API_KEY on the API.');

    const messages: Message[] = [{role: 'user', content: question}];
    const sources: AdminAskAnswer['sources'] = [];

    for (let round = 0; round < ASK_MAX_ROUNDS; round++) {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01'},
        body: JSON.stringify({
          model: opts.model ?? ASK_MODEL,
          max_tokens: ASK_MAX_TOKENS,
          system: SYSTEM_PROMPT,
          tools: TOOLS,
          messages,
        }),
      });
      if (!res.ok) throw new Error(`Anthropic API answered ${res.status}`);
      const data = (await res.json()) as {content?: Block[]; stop_reason?: string};
      const content = data.content ?? [];
      const uses = content.filter(b => b.type === 'tool_use');

      if (data.stop_reason !== 'tool_use' || uses.length === 0) {
        const answer = content
          .filter(b => b.type === 'text')
          .map(b => b.text ?? '')
          .join('\n')
          .trim();
        return {answer: answer || 'No answer was produced.', sources};
      }

      messages.push({role: 'assistant', content});
      const results: unknown[] = [];
      for (const use of uses) {
        const input = use.input ?? {};
        sources.push({tool: use.name ?? '', input});
        console.info(`[ask] tool=${use.name}`);
        let out: string;
        let isError = false;
        try {
          const handler = HANDLERS[use.name ?? ''];
          if (!handler) throw new Error(`Unknown tool ${use.name}`);
          out = JSON.stringify(scrub(await handler(input)));
        } catch (e) {
          isError = true;
          out = JSON.stringify({error: e instanceof Error ? e.message : 'tool failed'});
        }
        results.push({type: 'tool_result', tool_use_id: use.id, content: out.slice(0, 20000), is_error: isError});
      }
      messages.push({role: 'user', content: results});
    }

    return {
      answer: `I could not finish within ${ASK_MAX_ROUNDS} tool rounds. Try a narrower question.`,
      sources,
    };
  }
}
