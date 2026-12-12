import {createHash, randomBytes} from 'node:crypto';
import {crc32} from 'node:zlib';

/**
 * Secret API keys: `sk_emailmile_` + 43 base62 characters of entropy + 6 base62 characters of CRC32.
 *
 * Server-only (uses node:crypto), so it is exported as `@plunk/shared/api-keys` and not from the
 * package root, which the dashboard bundles. Constants and zod schemas the dashboard needs live in
 * `schemas/`.
 */

export const API_KEY_PREFIX = 'sk_emailmile_';
/** Keys issued before the rename. Same entropy and checksum, previous prefix. */
const PREVIOUS_API_KEY_PREFIX = 'sk_emailmile_';
const V1_PREFIXES = [API_KEY_PREFIX, PREVIOUS_API_KEY_PREFIX];
const ENTROPY_LENGTH = 43;
const CHECKSUM_LENGTH = 6;
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Exact shape of a current V1 key, usable as a secret-scanning regex. */
export const API_KEY_PATTERN = /^sk_emailmile_[0-9A-Za-z]{49}$/;

export type ParsedApiKey = {format: 'V1'} | {format: 'LEGACY'} | {format: 'INVALID'};

function toBase62(bytes: Buffer, length: number): string {
  let value = BigInt('0x' + (bytes.length ? bytes.toString('hex') : '0'));
  let out = '';
  while (value > 0n) {
    out = BASE62[Number(value % 62n)] + out;
    value /= 62n;
  }
  return out.padStart(length, '0');
}

function checksum(entropy: string): string {
  const crc = crc32(Buffer.from(entropy, 'utf8'));
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(crc >>> 0);
  return toBase62(buf, CHECKSUM_LENGTH);
}

export function generateApiKey(): string {
  const entropy = toBase62(randomBytes(32), ENTROPY_LENGTH);
  return `${API_KEY_PREFIX}${entropy}${checksum(entropy)}`;
}

/**
 * Classifies a bearer token without touching storage. Anything starting with `sk_` that is not a
 * V1 key is LEGACY: keys generated before this format were `sk_` + hex, but nothing ever
 * enforced the length, so the legacy check is the prefix alone. A V1 key with a bad
 * shape or checksum is INVALID and is rejected without a database lookup.
 * New keys use `sk_emailmile_`. Keys that already use `sk_emailmile_` still verify.
 */
export function parseApiKey(key: string): ParsedApiKey {
  const prefix = V1_PREFIXES.find(item => key.startsWith(item));
  if (prefix) {
    if (!new RegExp(`^${prefix}[0-9A-Za-z]{49}$`).test(key)) {
      return {format: 'INVALID'};
    }
    const body = key.slice(prefix.length);
    const entropy = body.slice(0, ENTROPY_LENGTH);
    const sum = body.slice(ENTROPY_LENGTH);
    return sum === checksum(entropy) ? {format: 'V1'} : {format: 'INVALID'};
  }
  if (key.startsWith('sk_') && key.length > 3) {
    return {format: 'LEGACY'};
  }
  return {format: 'INVALID'};
}

/** sha256 of the full key in hex. Must match the SQL backfill: encode(sha256(convert_to(key, 'UTF8')), 'hex'). */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

export function lastFour(key: string): string {
  return key.slice(-4);
}
