import dns from 'node:dns/promises';

/**
 * DNS checks for the shared Kumo DKIM key. This file does not read environment
 * variables and never handles a private key. Callers pass the public `p=` value.
 */

const ABSENT_DNS = new Set(['ENOTFOUND', 'ENODATA', 'EBADNAME', 'ENOTIMP']);
const LOOKUP_TIMEOUT_MS = 10_000;
const DOMAIN_NAME =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export class DnsTemporaryError extends Error {
  constructor(host: string, cause: unknown) {
    super(`Temporary DNS failure for ${host}`);
    this.name = 'DnsTemporaryError';
    this.cause = cause;
  }
}

export interface DnsMx {
  exchange: string;
  priority: number;
}

export interface DomainDnsAnswers {
  /** Null when the name has no TXT records. */
  dkimTxt: string[][] | null;
  /** Null when the MAIL FROM host has no TXT records. */
  spfTxt: string[][] | null;
  /** Null when the MAIL FROM host has no MX records. */
  mx: DnsMx[] | null;
}

export interface DomainDnsExpectation {
  /** DKIM `p=` value. Whitespace is ignored. */
  publicKey: string;
  /** Exact SPF string the dashboard tells the customer to publish. Null when it is not configured. */
  spf: string | null;
  /** Bounce MX hostname. Null when it is not configured. */
  bounceMx: string | null;
}

export interface DomainDnsMatch {
  dkim: boolean;
  spf: boolean;
  mx: boolean;
  verified: boolean;
}

export function normalizeDkimPublicKey(publicKey: string): string {
  return publicKey.replace(/\s+/g, '');
}

export function isPrivateKeyMaterial(publicKey: string): boolean {
  const key = normalizeDkimPublicKey(publicKey);
  return key.includes('-----') || /PRIVATE/i.test(key);
}

/**
 * TXT value customers publish at `<selector>._domainkey`. Returns null when the
 * value is empty or looks like a private key, so that material is never shown.
 */
export function publicDkimRecord(publicKey: string): string | null {
  const key = normalizeDkimPublicKey(publicKey);
  if (!key || isPrivateKeyMaterial(publicKey)) {
    return null;
  }
  return `v=DKIM1; k=rsa; p=${key}`;
}

export function assertDkimPublicKey(publicKey: string): string {
  const key = normalizeDkimPublicKey(publicKey);
  if (!key) {
    throw new Error('DKIM public key is not configured. Set DKIM_PUBLIC_KEY to the p= value before adding a domain.');
  }
  if (isPrivateKeyMaterial(publicKey)) {
    throw new Error('DKIM_PUBLIC_KEY must be the public p= value, not a private key.');
  }
  return key;
}

/** SPF TXT built from the include host, or from the egress addresses when no include is set. */
export function buildSpfRecord(spfInclude: string, egressIps: string): string | null {
  const include = spfInclude.trim();
  if (include) {
    return `v=spf1 include:${include} -all`;
  }
  const ips = egressIps
    .split(',')
    .map(ip => ip.trim())
    .filter(ip => ip.length > 0);
  if (ips.length === 0) {
    return null;
  }
  return `v=spf1 ${ips.map(ip => `ip4:${ip}`).join(' ')} -all`;
}

export function normalizeSpf(value: string): string {
  return value.replace(/^"+|"+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** `p=` values from TXT records. Chunks of one record are joined, then whitespace is removed. */
export function dkimPValues(records: string[][]): string[] {
  const values: string[] = [];
  for (const chunks of records) {
    const text = chunks.join('').replace(/\s+/g, '');
    const match = /(?:^|;)p=([^;]*)/i.exec(text);
    const value = match?.[1];
    if (value) {
      values.push(value);
    }
  }
  return values;
}

export function mxHostMatches(records: DnsMx[], expectedHost: string): boolean {
  const expected = expectedHost.replace(/\.$/, '').trim().toLowerCase();
  if (!expected) {
    return false;
  }
  return records.some(record => record.exchange.replace(/\.$/, '').trim().toLowerCase() === expected);
}

/**
 * Verified only when the DKIM `p=` matches, the MAIL FROM SPF matches, and an MX
 * points at the bounce host. A different key or a missing record stays unverified.
 */
export function domainDnsMatches(answers: DomainDnsAnswers, expected: DomainDnsExpectation): DomainDnsMatch {
  const publicKey = normalizeDkimPublicKey(expected.publicKey);
  const dkim =
    publicKey.length > 0 &&
    !isPrivateKeyMaterial(expected.publicKey) &&
    answers.dkimTxt !== null &&
    dkimPValues(answers.dkimTxt).some(value => value === publicKey);

  const spfExpected = expected.spf?.trim() ?? '';
  const spf =
    spfExpected.length > 0 &&
    answers.spfTxt !== null &&
    answers.spfTxt.some(chunks => normalizeSpf(chunks.join('')) === normalizeSpf(spfExpected));

  const mxExpected = expected.bounceMx?.trim() ?? '';
  const mx = mxExpected.length > 0 && answers.mx !== null && mxHostMatches(answers.mx, mxExpected);

  return {dkim, spf, mx, verified: dkim && spf && mx};
}

function isAbsent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ABSENT_DNS.has(String((error as {code: unknown}).code))
  );
}

function withTimeout<T>(promise: Promise<T>, host: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new DnsTemporaryError(host, new Error('timeout'))), LOOKUP_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

async function resolveTxt(host: string): Promise<string[][] | null> {
  try {
    return await withTimeout(dns.resolveTxt(host), host);
  } catch (error) {
    if (error instanceof DnsTemporaryError) {
      throw error;
    }
    if (isAbsent(error)) {
      return null;
    }
    throw new DnsTemporaryError(host, error);
  }
}

async function resolveMx(host: string): Promise<DnsMx[] | null> {
  try {
    const records = await withTimeout(dns.resolveMx(host), host);
    return records.map(record => ({exchange: record.exchange, priority: record.priority}));
  } catch (error) {
    if (error instanceof DnsTemporaryError) {
      throw error;
    }
    if (isAbsent(error)) {
      return null;
    }
    throw new DnsTemporaryError(host, error);
  }
}

/**
 * Look up the DKIM TXT and the MAIL FROM MX and SPF. A name that does not exist
 * comes back null. A resolver timeout or a server failure throws {@link DnsTemporaryError}
 * so the caller can leave the current verified flag alone.
 */
export async function lookupDomainDns(
  domain: string,
  selector: string,
  mailFromSubdomain: string,
): Promise<DomainDnsAnswers> {
  if (!DOMAIN_NAME.test(domain) || !DNS_LABEL.test(selector) || !DNS_LABEL.test(mailFromSubdomain)) {
    return {dkimTxt: null, spfTxt: null, mx: null};
  }

  const dkimName = `${selector}._domainkey.${domain}`;
  const mailFrom = `${mailFromSubdomain}.${domain}`;
  const [dkimTxt, spfTxt, mx] = await Promise.all([resolveTxt(dkimName), resolveTxt(mailFrom), resolveMx(mailFrom)]);
  return {dkimTxt, spfTxt, mx};
}
