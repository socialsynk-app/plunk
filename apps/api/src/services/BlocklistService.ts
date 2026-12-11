import {Resolver} from 'node:dns/promises';
import {isIPv4} from 'node:net';

import signale from 'signale';

import {KUMO_EGRESS_IPS} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {MtaService} from './MtaService.js';

/**
 * Blocklist (DNSBL / URI blocklist) checks for the IPs we send from and the domains we send as.
 *
 * A DNSBL answers an A query for `<reversed-ip>.<zone>` with 127.x.y.z when the IP is listed and
 * NXDOMAIN when it is not. Some lists answer 127.255.255.x to mean "your resolver is not allowed
 * to ask" (Spamhaus refuses public resolvers like 8.8.8.8 and heavy shared resolvers). That is not
 * a listing and not "clean" either, so it is stored as an error and shown as unchecked.
 */

export interface BlocklistDef {
  /** Zone to query. */
  zone: string;
  /** Short label for the UI. */
  name: string;
  type: 'ip' | 'domain';
  /** Answer prefix that means the list refused the query rather than answering about the subject. */
  refusedPrefix?: string;
}

/** Editable data: free, live lists. Add or remove lines here. */
export const BLOCKLISTS: BlocklistDef[] = [
  {zone: 'zen.spamhaus.org', name: 'Spamhaus ZEN', type: 'ip', refusedPrefix: '127.255.255.'},
  {zone: 'bl.spamcop.net', name: 'SpamCop', type: 'ip'},
  {zone: 'b.barracudacentral.org', name: 'Barracuda', type: 'ip'},
  {zone: 'psbl.surriel.com', name: 'PSBL', type: 'ip'},
  {zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1', type: 'ip'},
  {zone: 'bl.mailspike.net', name: 'Mailspike', type: 'ip'},
  {zone: 'dnsbl.dronebl.org', name: 'DroneBL', type: 'ip'},
  {zone: 'spam.dnsbl.anonmails.de', name: 'anonmails', type: 'ip'},
  {zone: 'truncate.gbudb.net', name: 'GBUdb Truncate', type: 'ip'},
  {zone: 'dbl.spamhaus.org', name: 'Spamhaus DBL', type: 'domain', refusedPrefix: '127.255.255.'},
  {zone: 'multi.surbl.org', name: 'SURBL', type: 'domain'},
  {zone: 'multi.uribl.com', name: 'URIBL', type: 'domain'},
  {zone: 'dbl.nordspam.com', name: 'NordSpam DBL', type: 'domain'},
];

const LOOKUP_TIMEOUT_MS = 3000;
const CONCURRENCY = 12;

export interface LookupResult {
  listed: boolean;
  response: string | null;
  error: string | null;
}

/** 1.2.3.4 -> 4.3.2.1 */
export function reverseIp(ip: string): string {
  return ip.split('.').reverse().join('.');
}

/** Pure: turn a DNS outcome into a result. `answers` is the A records, `code` a DNS error code. */
export function interpret(def: Pick<BlocklistDef, 'refusedPrefix'>, answers: string[] | null, code: string | null): LookupResult {
  if (answers && answers.length > 0) {
    const first = answers[0]!;
    if (def.refusedPrefix && answers.some(a => a.startsWith(def.refusedPrefix!))) {
      return {listed: false, response: first, error: `List refused the query (${first}): use your own resolver, not a public one`};
    }
    // Anything outside 127/8 is not a listing: some resolvers hijack NXDOMAIN.
    if (!first.startsWith('127.')) {
      return {listed: false, response: first, error: `Unexpected answer ${first}`};
    }
    return {listed: true, response: answers.join(','), error: null};
  }
  if (code === 'ENOTFOUND' || code === 'ENODATA') return {listed: false, response: null, error: null};
  return {listed: false, response: null, error: code ? `Lookup failed (${code})` : 'Lookup failed'};
}

function resolver(): Resolver {
  const r = new Resolver({timeout: LOOKUP_TIMEOUT_MS, tries: 1});
  const servers = (process.env.BLOCKLIST_DNS_SERVERS ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (servers.length > 0) r.setServers(servers);
  return r;
}

export async function lookup(def: BlocklistDef, subject: string, r: Pick<Resolver, 'resolve4'> = resolver()): Promise<LookupResult> {
  const name = def.type === 'ip' ? `${reverseIp(subject)}.${def.zone}` : `${subject}.${def.zone}`;
  try {
    const answers = await Promise.race([
      r.resolve4(name),
      new Promise<never>((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), {code: 'ETIMEOUT'})), LOOKUP_TIMEOUT_MS + 500)),
    ]);
    return interpret(def, answers, null);
  } catch (error) {
    return interpret(def, null, (error as {code?: string}).code ?? 'UNKNOWN');
  }
}

export interface Subject {
  type: 'ip' | 'domain';
  subject: string;
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({length: Math.min(size, queue.length)}, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

export class BlocklistService {
  /** IPv4 egress addresses in use: KUMO_EGRESS_IPS plus the MTA's configured IPs when reachable. */
  public static async egressIps(): Promise<string[]> {
    const found = new Set<string>();
    for (const raw of KUMO_EGRESS_IPS.split(',')) {
      const ip = raw.trim();
      if (isIPv4(ip)) found.add(ip);
    }
    if (MtaService.configured) {
      try {
        const state = await MtaService.state();
        for (const ip of state.ips) {
          const addr = (ip.address ?? '').split('/')[0]!.trim();
          if (isIPv4(addr)) found.add(addr);
        }
      } catch {
        /* MTA unreachable: fall back to what the environment says */
      }
    }
    return [...found];
  }

  /** Name -> address for egress sources, so rows keyed by IP name can show their address. */
  public static async addressByName(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!MtaService.configured) return out;
    try {
      for (const ip of (await MtaService.state()).ips) {
        const addr = (ip.address ?? '').split('/')[0]!.trim();
        if (ip.name && isIPv4(addr)) out.set(ip.name, addr);
      }
    } catch {
      /* unreachable */
    }
    return out;
  }

  public static async subjects(): Promise<Subject[]> {
    const ips = await this.egressIps();
    const domains = await prisma.domain.findMany({where: {verified: true}, select: {domain: true}, distinct: ['domain']});
    return [
      ...ips.map(subject => ({type: 'ip' as const, subject})),
      ...domains.map(d => ({type: 'domain' as const, subject: d.domain.toLowerCase()})),
    ];
  }

  /** Run every list for one subject and store the results. */
  public static async checkSubject(subject: Subject, r = resolver()): Promise<number> {
    const lists = BLOCKLISTS.filter(l => l.type === subject.type);
    const results = await Promise.all(lists.map(async def => ({def, result: await lookup(def, subject.subject, r)})));
    const checkedAt = new Date();
    await prisma.$transaction(
      results.map(({def, result}) =>
        prisma.blocklistCheck.upsert({
          where: {subjectType_subject_list: {subjectType: subject.type, subject: subject.subject, list: def.zone}},
          create: {subjectType: subject.type, subject: subject.subject, list: def.zone, ...result, checkedAt},
          update: {...result, checkedAt},
        }),
      ),
    );
    return results.length;
  }

  /** Check every subject in use, then drop rows for subjects (or lists) no longer in use. */
  public static async runAll(): Promise<{subjects: number; lookups: number; listed: number; purged: number}> {
    const subjects = await this.subjects();
    const r = resolver();
    let lookups = 0;
    await pool(subjects, Math.max(1, Math.floor(CONCURRENCY / 4)), async s => {
      try {
        lookups += await this.checkSubject(s, r);
      } catch (error) {
        signale.error(`[BLOCKLIST] ${s.type} ${s.subject} failed:`, error);
      }
    });

    const inUse = subjects.map(s => ({subjectType: s.type, subject: s.subject}));
    const purged = await prisma.blocklistCheck.deleteMany({
      where: {
        OR: [
          ...(inUse.length ? [{NOT: {OR: inUse.map(s => ({AND: [{subjectType: s.subjectType}, {subject: s.subject}]}))}}] : [{}]),
          {list: {notIn: BLOCKLISTS.map(l => l.zone)}},
        ],
      },
    });
    const listed = await prisma.blocklistCheck.count({where: {listed: true}});
    return {subjects: subjects.length, lookups, listed, purged: purged.count};
  }
}
