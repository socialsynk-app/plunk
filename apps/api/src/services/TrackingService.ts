import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Open and click tracking for transports that do not track mail themselves.
 *
 * SES rewrites links and adds a pixel through its configuration set. An own mail server
 * does neither, so Emailmile does it before the MIME is built: links go through
 * `/t/c/<token>?u=<url>&s=<sig>` and a 1×1 pixel at `/t/o/<token>` is appended.
 *
 * The token is `<email id>.<hmac>`, so an id cannot be guessed or changed. The click
 * signature covers the email id and the URL, so the redirect only goes where the email
 * pointed (no open redirect).
 */

/** Links that are never wrapped: list management must keep working when tracking breaks. */
const NEVER_WRAP = [/\/unsubscribe\//i, /\/subscribe\//i, /\/manage\//i];

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function mac(secret: string, ...parts: string[]): string {
  return b64url(createHmac('sha256', secret).update(parts.join('\n')).digest()).slice(0, 32);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function trackingToken(secret: string, emailId: string): string {
  return `${emailId}.${mac(secret, 'email', emailId)}`;
}

/** The email id inside a token, or null when the token is malformed or not signed by us. */
export function verifyTrackingToken(secret: string, token: string): string | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) {
    return null;
  }
  const emailId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  return safeEqual(sig, mac(secret, 'email', emailId)) ? emailId : null;
}

/**
 * Local part of the `mailto:` List-Unsubscribe address: `unsub+<email id hex>.<sig>`.
 *
 * RFC 5321 caps a local part at 64 octets, so the id loses its dashes and the
 * signature is 16 hex characters. Hex, not base64, because mail systems may fold
 * the case of a local part. Returns null for an id that is not a UUID.
 */
export function unsubscribeLocalPart(secret: string, emailId: string): string | null {
  if (!UUID.test(emailId)) {
    return null;
  }
  const id = emailId.toLowerCase();
  return `unsub+${id.replace(/-/g, '')}.${unsubscribeSig(secret, id)}`;
}

/** The email id inside an unsubscribe local part, or null when it is not one we signed. */
export function verifyUnsubscribeLocalPart(secret: string, localPart: string): string | null {
  const match = /^unsub\+([0-9a-f]{32})\.([0-9a-f]{16})$/.exec(localPart.toLowerCase());
  if (!match) {
    return null;
  }
  const hex = match[1]!;
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return safeEqual(match[2]!, unsubscribeSig(secret, id)) ? id : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unsubscribeSig(secret: string, emailId: string): string {
  return createHmac('sha256', secret).update(`unsub\n${emailId}`).digest('hex').slice(0, 16);
}

export function clickSignature(secret: string, emailId: string, url: string): string {
  return mac(secret, 'click', emailId, url);
}

export function verifyClick(secret: string, emailId: string, url: string, sig: string): boolean {
  return safeEqual(sig, clickSignature(secret, emailId, url));
}

export function clickUrl(apiUri: string, secret: string, emailId: string, url: string): string {
  const token = trackingToken(secret, emailId);
  const params = new URLSearchParams({u: url, s: clickSignature(secret, emailId, url)});
  return `${apiUri.replace(/\/$/, '')}/t/c/${token}?${params.toString()}`;
}

export function openPixelUrl(apiUri: string, secret: string, emailId: string): string {
  return `${apiUri.replace(/\/$/, '')}/t/o/${trackingToken(secret, emailId)}`;
}

function decodeEntities(href: string): string {
  return href.replace(/&amp;/gi, '&');
}

function encodeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function shouldWrap(href: string, oneClickUrl?: string): boolean {
  if (!/^https?:\/\//i.test(href)) {
    return false; // mailto:, tel:, anchors, template leftovers
  }
  if (oneClickUrl && href === oneClickUrl) {
    return false;
  }
  return !NEVER_WRAP.some(re => re.test(href));
}

export interface ApplyTrackingParams {
  html: string;
  emailId: string;
  apiUri: string;
  secret: string;
  /** The sender's RFC 8058 one-click URL, which must reach the recipient unwrapped. */
  oneClickUrl?: string;
}

/**
 * Wrap `http(s)` hrefs on `<a>` tags and append the open pixel. Links marked
 * `data-plunk-no-track` and list-management links are left alone.
 */
export function applyTracking({html, emailId, apiUri, secret, oneClickUrl}: ApplyTrackingParams): string {
  const wrapped = html.replace(/<a\b[^>]*>/gi, tag => {
    if (/\bdata-plunk-no-track\b/i.test(tag) || /\bdata-plunk-one-click\b/i.test(tag)) {
      return tag;
    }
    return tag.replace(/(\bhref\s*=\s*)(["'])(.*?)\2/i, (whole, prefix: string, quote: string, raw: string) => {
      const href = decodeEntities(raw.trim());
      if (!shouldWrap(href, oneClickUrl)) {
        return whole;
      }
      return `${prefix}${quote}${encodeAttr(clickUrl(apiUri, secret, emailId, href))}${quote}`;
    });
  });

  const pixel = `<img src="${encodeAttr(openPixelUrl(apiUri, secret, emailId))}" width="1" height="1" alt="" style="display:none;width:1px;height:1px;border:0" />`;
  return /<\/body>/i.test(wrapped) ? wrapped.replace(/<\/body>/i, `${pixel}</body>`) : `${wrapped}${pixel}`;
}

/**
 * Fetches made by software rather than a person: security scanners that open every link and
 * image on delivery, crawlers and link previews. Mail-provider image proxies are not here.
 * Gmail's and Yahoo's proxies fetch the pixel when the recipient opens the message, and
 * SES counts Apple Mail Privacy Protection prefetches as opens too, so dropping them would
 * make opens on this path lower than on SES for the same mail.
 */
const AUTOMATED_AGENTS = [
  /\bbot\b|crawler|spider|preview/i,
  /Barracuda|Mimecast|Proofpoint|SafeLinks|LinkScanner/i,
];

export function isAutomatedFetch(userAgent: string | undefined): boolean {
  if (!userAgent) {
    return true;
  }
  return AUTOMATED_AGENTS.some(re => re.test(userAgent.trim()));
}

/** 43-byte transparent GIF. */
export const PIXEL_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
