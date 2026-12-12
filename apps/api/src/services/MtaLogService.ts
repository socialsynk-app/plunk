import {timingSafeEqual} from 'node:crypto';

import type {MtaEventKind, Prisma} from '@plunk/db';
import {EmailStatus, Prisma as PrismaNamespace} from '@plunk/db';
import {isMailboxSimulatorAddress} from '@plunk/shared';
import signale from 'signale';

import {MTA_AUTH_TOKEN, TRACKING_SECRET} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {CampaignService} from './CampaignService.js';
import {failedStatus, nextStatus} from './emailStatus.js';
import {EventService} from './EventService.js';
import {NtfyService} from './NtfyService.js';
import {SecurityService} from './SecurityService.js';
import {verifyTrackingToken} from './TrackingService.js';

/**
 * Classification names that mean the recipient address is the problem.
 * DNSFailure is in this set on purpose: a domain that does not resolve is not a
 * reputation event, and the plan treats it as a bad recipient.
 */
const RECIPIENT_BOUNCE = new Set(['InvalidRecipient', 'BadDomain', 'InactiveMailbox', 'DNSFailure']);

/** The message was refused for policy, content, or the sender. The address stays subscribed. */
const POLICY_BOUNCE = new Set([
  'InvalidSender',
  'AuthenticationFailed',
  'PolicyRelated',
  'SpamBlock',
  'SpamContent',
  'SpamRelated',
  'TooManyRecipients',
  'RelayDenied',
  'RelayingIssues',
  'Reputation',
  'ContentRelated',
  'ProhibitedAttachment',
  'VirusRelated',
  'BadConfiguration',
]);

const QUOTA_BOUNCE = new Set(['QuotaIssues', 'MessageExpired']);

/**
 * A Bounce record with one of these classes will not be retried by the MTA. Leaving the
 * row SENT would hide a message that is already finished, so it becomes FAILED.
 */
const TRANSIENT_CLASS = new Set([
  'TransientFailure',
  'NoAnswerFromHost',
  'BadConnection',
  'RoutingErrors',
  'ProtocolErrors',
]);

/** Vacation mail and list probes. Suppressing these would unsubscribe a live recipient. */
const NON_FAILURE = new Set(['AutoReply', 'Subscribe', 'Unsubscribe', 'ChallengeResponse']);

const ACTIONABLE = new Set([
  'Delivery',
  'Bounce',
  'TransientFailure',
  'Expiration',
  'AdminBounce',
  'OOB',
  'Feedback',
]);

/** Operational records. Acknowledged so the hook does not retry them for four days. */
const INFORMATIONAL = new Set([
  'Reception',
  'Delayed',
  'Rejection',
  'AdminRebind',
  'DeferredInjectionRebind',
  'XferOut',
  'XferIn',
  'Any',
]);

export type MtaEffectKind =
  | 'delivery'
  | 'recipient-bounce'
  | 'unknown-bounce'
  | 'transient'
  | 'policy-failure'
  | 'complaint';

export interface ParsedMtaRecord {
  /** the MTA's message id. Shared by every record logged for one message. */
  id: string;
  /**
   * Receipt key for one record. A message logs Reception, TransientFailure, then
   * Delivery or AdminBounce under one id, so the id alone would drop the outcome as a
   * duplicate of the first deferral. The hook redelivers the same record with the same
   * type, attempt count and event time, so those make the key stable across retries.
   */
  receiptId: string;
  type: string;
  emailId: string;
  tenant?: string;
  recipient?: string;
  classification: string;
  egressPool?: string;
  egressSource?: string;
  responseCode?: number;
  responseContent?: string;
  /** MTA `campaign` meta: marketing or transactional. */
  stream?: string;
  /** When the MTA logged the record. Absent or unparsable falls back to receipt time. */
  occurredAt?: Date;
}

export type MtaDecision =
  | {action: 'ack'}
  | {action: 'retry'}
  | {action: 'bad-request'}
  | {action: 'ignore'}
  | {action: 'apply'; record: ParsedMtaRecord; effect: MtaEffectKind};

export interface MtaHandleResult {
  status: number;
  body: {success: boolean; error?: string; duplicate?: boolean};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function recipientOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (Array.isArray(value)) {
    return text(value[0]);
  }
  return undefined;
}

export function bearerMatches(header: string | undefined, token: string): boolean {
  const prefix = 'Bearer ';
  if (!header?.startsWith(prefix)) {
    return false;
  }
  const presented = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(token);
  if (presented.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(presented, expected);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof PrismaNamespace.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Decide what one MTA log record should do, before any database write.
 *
 * An unknown type is a retry (HTTP 500). The hook must not treat an unhandled
 * delivery outcome as finished. Reception and the other operational records are
 * acknowledged. A test inject has no `emailmile_email_id` and is ignored.
 */
export function decideMtaRecord(body: unknown): MtaDecision {
  const record = asRecord(body);
  if (!record) {
    return {action: 'bad-request'};
  }

  const type = text(record.type);
  if (!type) {
    return {action: 'bad-request'};
  }
  if (INFORMATIONAL.has(type)) {
    return {action: 'ack'};
  }
  if (!ACTIONABLE.has(type)) {
    return {action: 'retry'};
  }

  const id = text(record.id);
  if (!id) {
    return {action: 'bad-request'};
  }

  const meta = asRecord(record.meta);
  // Out-of-band bounces and complaints arrive as new messages, so they carry no
  // emailmile_email_id. The MTA copies the signed X-Emailmile-Ref header from the quoted original.
  const ref = text(meta?.emailmile_ref);
  const emailId = text(meta?.emailmile_email_id) ?? (ref && TRACKING_SECRET ? verifyTrackingToken(TRACKING_SECRET, ref) : null) ?? undefined;
  if (!emailId) {
    return {action: 'ignore'};
  }

  const response = asRecord(record.response);
  const classification = text(record.bounce_classification) ?? 'Uncategorized';
  const attempts = typeof record.num_attempts === 'number' ? record.num_attempts : 0;
  const eventTime = text(record.event_time) ?? String(record.timestamp ?? '');
  const parsed: ParsedMtaRecord = {
    id,
    receiptId: `${id}:${type}:${attempts}:${eventTime}`.slice(0, 191),
    type,
    emailId,
    tenant: text(meta?.tenant),
    recipient: recipientOf(record.recipient),
    classification,
    egressPool: text(record.egress_pool),
    egressSource: text(record.egress_source),
    responseCode: typeof response?.code === 'number' ? response.code : undefined,
    responseContent: text(response?.content),
    stream: text(meta?.campaign),
    occurredAt: parseMtaTime(record.event_time, record.timestamp),
  };

  if ((type === 'Bounce' || type === 'OOB') && NON_FAILURE.has(classification)) {
    return {action: 'ack'};
  }

  return {action: 'apply', record: parsed, effect: effectFor(type, classification)};
}

function parseMtaTime(eventTime: unknown, timestamp: unknown): Date | undefined {
  if (typeof eventTime === 'string') {
    const d = new Date(eventTime);
    if (!Number.isNaN(d.getTime())) {
      return d;
    }
  }
  if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
    // The MTA logs unix seconds.
    const d = new Date(timestamp > 1e11 ? timestamp : timestamp * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d;
    }
  }
  return undefined;
}

/**
 * What a record means for deliverability, for the admin views. Mailbox-full and
 * expiry are QUOTA, refusals about us are POLICY, an address problem is HARD, a deferral
 * is SOFT. AdminBounce is an operator purge and tells nothing about the recipient: OTHER.
 */
export function mtaEventKind(type: string, classification: string, effect: MtaEffectKind): MtaEventKind {
  switch (effect) {
    case 'delivery':
      return 'DELIVERED';
    case 'recipient-bounce':
    case 'unknown-bounce':
      return 'HARD';
    case 'transient':
      return 'SOFT';
    case 'complaint':
      return 'COMPLAINT';
    case 'policy-failure':
      if (type === 'AdminBounce') {
        return 'OTHER';
      }
      if (type === 'Expiration' || QUOTA_BOUNCE.has(classification)) {
        return 'QUOTA';
      }
      if (POLICY_BOUNCE.has(classification)) {
        return 'POLICY';
      }
      if (TRANSIENT_CLASS.has(classification)) {
        return 'SOFT';
      }
      return 'OTHER';
  }
}

function domainOf(address: string | undefined | null): string | null {
  if (!address) {
    return null;
  }
  const at = address.lastIndexOf('@');
  if (at === -1) {
    return null;
  }
  const domain = address
    .slice(at + 1)
    .replace(/[>\s]/g, '')
    .toLowerCase();
  return domain || null;
}

/** Record types that carry the egress the message actually left through. OOB and Feedback arrive as new inbound mail. */
const EGRESS_TYPES = new Set(['Delivery', 'Bounce', 'TransientFailure', 'Expiration', 'AdminBounce']);

function effectFor(type: string, classification: string): MtaEffectKind {
  if (type === 'Delivery') {
    return 'delivery';
  }
  if (type === 'Feedback') {
    return 'complaint';
  }
  if (type === 'TransientFailure') {
    return 'transient';
  }
  if (type === 'Expiration' || type === 'AdminBounce') {
    return 'policy-failure';
  }

  if (RECIPIENT_BOUNCE.has(classification)) {
    return 'recipient-bounce';
  }
  if (POLICY_BOUNCE.has(classification) || QUOTA_BOUNCE.has(classification) || TRANSIENT_CLASS.has(classification)) {
    return 'policy-failure';
  }
  return 'unknown-bounce';
}

/** The enhanced status code, for example 5.1.1, from the remote server's text. */
function enhancedCodeOf(content: string | undefined): string | null {
  const match = content?.match(/\b([245])\.\d{1,3}\.\d{1,3}\b/);
  return match ? match[0] : null;
}

function outcomeError(record: ParsedMtaRecord): string {
  const content = (record.responseContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const code = record.responseCode ? `${record.responseCode} ` : '';
  return `${record.classification}: ${code}${content}`.trim().slice(0, 500);
}

/**
 * Apply one authenticated MTA log record.
 *
 * The receipt row is inserted before the side effects. A unique violation means this
 * record id was already applied, and the handler returns 200 without tracking the
 * event again. If a side effect throws, the receipt is deleted and the response is
 * 500, which the hook retries. A missing bearer on the server is 503 for the same
 * reason: the hook retries until the token is configured. A wrong bearer is 401,
 * which the hook does not retry.
 */
export class MtaLogService {
  public static async handle(body: unknown, authorization: string | undefined): Promise<MtaHandleResult> {
    if (!MTA_AUTH_TOKEN) {
      signale.error('[MTA] Webhook refused: MTA_AUTH_TOKEN is not set');
      return {status: 503, body: {success: false, error: 'Webhook token is not configured'}};
    }
    if (!bearerMatches(authorization, MTA_AUTH_TOKEN)) {
      return {status: 401, body: {success: false, error: 'Invalid bearer token'}};
    }

    const decision = decideMtaRecord(body);
    if (decision.action === 'ack' || decision.action === 'ignore') {
      return {status: 200, body: {success: true}};
    }
    if (decision.action === 'bad-request') {
      return {status: 400, body: {success: false, error: 'Malformed log record'}};
    }
    if (decision.action === 'retry') {
      const type = asRecord(body)?.type;
      signale.error(`[MTA] Unhandled log record type: ${String(type)}`);
      return {status: 500, body: {success: false, error: 'Unhandled log record type'}};
    }

    return this.apply(decision.record, decision.effect);
  }

  private static async apply(record: ParsedMtaRecord, effect: MtaEffectKind): Promise<MtaHandleResult> {
    const email = await prisma.email.findUnique({
      where: {id: record.emailId},
      include: {contact: true, project: true},
    });
    if (!email) {
      signale.error(`[MTA] ${record.type} dropped — no email for emailmile_email_id ${record.emailId}`);
      return {status: 500, body: {success: false, error: 'Email not found'}};
    }

    if (record.tenant && record.tenant !== email.projectId) {
      signale.error(
        `[MTA] ${record.type} ${record.id} tenant ${record.tenant} does not match project ${email.projectId}`,
      );
      const claimed = await this.claim(record.receiptId, email.id, record.type);
      if (claimed === 'duplicate') {
        return {status: 200, body: {success: true, duplicate: true}};
      }
      return {status: 200, body: {success: true}};
    }

    const simulated = email.simulated || isMailboxSimulatorAddress(record.recipient);
    const now = new Date();

    // The receipt and the MtaEvent commit together, so a redelivered record cannot be counted twice.
    const egressSource = record.egressSource ?? email.egressSource ?? null;
    const egressPool = record.egressPool ?? email.egressPool ?? null;
    const claimed = await this.claim(record.receiptId, email.id, record.type, {
      id: record.receiptId,
      occurredAt: record.occurredAt ?? now,
      emailId: email.id,
      projectId: email.projectId,
      fromDomain: domainOf(email.from),
      recipientDomain: domainOf(record.recipient) ?? domainOf(email.contact.email),
      type: record.type,
      kind: mtaEventKind(record.type, record.classification, effect),
      classification: record.classification,
      smtpCode: record.responseCode ?? null,
      enhancedCode: enhancedCodeOf(record.responseContent),
      response: record.responseContent ? record.responseContent.replace(/\s+/g, ' ').trim().slice(0, 500) : null,
      egressPool,
      egressSource,
      stream: record.stream ?? null,
      sourceType: email.sourceType,
      simulated,
    });
    if (claimed === 'duplicate') {
      return {status: 200, body: {success: true, duplicate: true}};
    }

    const alreadyBounced = !!email.bouncedAt;
    const alreadyComplained = !!email.complainedAt;

    try {
      const updateData: Prisma.EmailUpdateInput = {};
      let eventName: string | undefined;
      let countsBounce = false;
      let countsComplaint = false;
      let unsubscribe = false;
      const eventData: Record<string, unknown> = {
        subject: email.subject,
        from: email.from,
        fromName: email.fromName,
        messageId: email.messageId,
        emailId: email.id,
        templateId: email.templateId,
        campaignId: email.campaignId,
        sourceType: email.sourceType,
        mtaId: record.id,
        egressPool: record.egressPool,
        egressSource: record.egressSource,
        bounceClassification: record.classification,
      };

      if (simulated) {
        updateData.simulated = true;
      }

      // Stamp where the message left from, so opens and clicks later roll up to the same IP.
      if (EGRESS_TYPES.has(record.type)) {
        if (record.egressSource) {
          updateData.egressSource = record.egressSource;
        }
        if (record.egressPool) {
          updateData.egressPool = record.egressPool;
        }
      }

      switch (effect) {
        case 'delivery':
          updateData.status = EmailStatus.DELIVERED;
          updateData.deliveredAt = email.deliveredAt ?? now;
          eventName = 'email.delivery';
          eventData.deliveredAt = (email.deliveredAt ?? now).toISOString();
          break;
        case 'recipient-bounce':
          updateData.status = EmailStatus.BOUNCED;
          updateData.bouncedAt = email.bouncedAt ?? now;
          countsBounce = true;
          unsubscribe = true;
          eventName = 'email.bounce';
          eventData.bouncedAt = (email.bouncedAt ?? now).toISOString();
          break;
        case 'unknown-bounce':
          updateData.status = EmailStatus.BOUNCED;
          updateData.bouncedAt = email.bouncedAt ?? now;
          unsubscribe = true;
          eventName = 'email.bounce';
          eventData.bouncedAt = (email.bouncedAt ?? now).toISOString();
          break;
        case 'transient':
          eventName = 'email.bounce';
          eventData.transientBounce = true;
          break;
        case 'policy-failure':
          updateData.status = failedStatus(email.status);
          if (updateData.status === EmailStatus.FAILED) {
            updateData.error = outcomeError(record);
          }
          eventName = 'email.failed';
          eventData.error = outcomeError(record);
          break;
        case 'complaint':
          updateData.status = EmailStatus.COMPLAINED;
          updateData.complainedAt = email.complainedAt ?? now;
          countsComplaint = true;
          unsubscribe = true;
          eventName = 'email.complaint';
          eventData.complainedAt = (email.complainedAt ?? now).toISOString();
          break;
      }

      if (unsubscribe) {
        await prisma.contact.update({
          where: {id: email.contactId},
          data: {subscribed: false, snoozedUntil: null},
        });
      }

      const next =
        effect === 'policy-failure'
          ? updateData.status
          : nextStatus(email.status, updateData.status as EmailStatus | undefined);
      const emailUpdate: Prisma.EmailUpdateInput = {...updateData, status: next};
      const writesEmail = Object.values(emailUpdate).some(value => value !== undefined);
      if (writesEmail) {
        await prisma.email.update({
          where: {id: email.id},
          data: emailUpdate,
        });
      }

      if (email.campaignId) {
        await CampaignService.markStatsDirty(email.campaignId);
      }

      const isNewSuppression = (countsBounce && !alreadyBounced) || (countsComplaint && !alreadyComplained);
      if (isNewSuppression && !simulated) {
        await SecurityService.checkAndEnforceSecurityLimits(email.projectId, countsComplaint ? 'complaint' : 'bounce');
      }

      if (eventName) {
        await EventService.trackEvent(email.projectId, eventName, email.contactId, email.id, eventData);
      }

      if (isNewSuppression && !simulated) {
        try {
          if (countsComplaint) {
            await NtfyService.notifyEmailComplaint(email.project.name, email.projectId, email.contact.email);
          } else if (countsBounce) {
            await NtfyService.notifyEmailBounce(
              email.project.name,
              email.projectId,
              email.contact.email,
              record.classification,
            );
          }
        } catch (error) {
          signale.error('[MTA] Bounce notification failed:', error);
        }
      }

      return {status: 200, body: {success: true}};
    } catch (error) {
      signale.error(`[MTA] Failed to apply ${record.type} ${record.id}:`, error);
      await prisma.$transaction([
        prisma.mtaEvent.deleteMany({where: {id: record.receiptId}}),
        prisma.mtaLogReceipt.deleteMany({where: {id: record.receiptId}}),
      ]).catch(() => undefined);
      return {status: 500, body: {success: false, error: 'Failed to apply log record'}};
    }
  }

  private static async claim(
    id: string,
    emailId: string,
    type: string,
    event?: Prisma.MtaEventUncheckedCreateInput,
  ): Promise<'new' | 'duplicate'> {
    try {
      if (event) {
        await prisma.$transaction([prisma.mtaLogReceipt.create({data: {id, emailId, type}}), prisma.mtaEvent.create({data: event})]);
      } else {
        await prisma.mtaLogReceipt.create({data: {id, emailId, type}});
      }
      return 'new';
    } catch (error) {
      if (isUniqueViolation(error)) {
        return 'duplicate';
      }
      throw error;
    }
  }
}
