import {EmailSourceType, EmailStatus} from '@plunk/db';
import {normalizeDomain} from '@plunk/shared';
import {simpleParser} from 'mailparser';
import sanitizeHtml from 'sanitize-html';
import signale from 'signale';

import {prisma} from '../database/prisma.js';
import {BillingLimitService} from './BillingLimitService.js';
import {ContactService} from './ContactService.js';
import {EventService} from './EventService.js';
import {MeterService} from './MeterService.js';

export interface InboundMessage {
  /** Envelope recipients. Each one is matched against verified domains. */
  recipients: string[];
  /** Envelope or From sender. A contact is upserted for it. */
  senderEmail?: string;
  senderFromHeader?: string;
  subject?: string;
  timestamp?: string;
  messageId?: string;
  /** Raw RFC 822 bytes, when the transport has them. */
  raw?: Buffer;
  /** Extra fields copied onto the `email.received` event, such as SES verdicts. */
  extraEventData?: Record<string, unknown>;
}

/** Parse raw RFC 822 into the sanitized HTML Emailmile stores. Undefined when there is no body. */
export async function sanitizedHtmlFromRaw(raw: Buffer): Promise<string | undefined> {
  try {
    const parsed = await simpleParser(raw);
    const html =
      (parsed.html ? String(parsed.html) : undefined) ?? parsed.textAsHtml ?? parsed.text ?? undefined;
    if (!html) {
      return undefined;
    }
    return sanitizeHtml(html, {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img']),
      allowedAttributes: {
        ...sanitizeHtml.defaults.allowedAttributes,
        img: ['src', 'alt', 'width', 'height'],
        '*': ['style'],
      },
      allowedSchemes: ['http', 'https', 'mailto'],
    });
  } catch (error) {
    signale.error('[INBOUND] Failed to parse email content:', error);
    return undefined;
  }
}

export class InboundEmailService {
  /**
   * Store one inbound message for every project that has a recipient's domain verified,
   * and emit `email.received`. Shared by the SES receipt path and the MTA inbound webhook.
   *
   * @returns the number of projects the message was stored for
   */
  public static async process(message: InboundMessage): Promise<number> {
    let stored = 0;
    const htmlBody = message.raw ? await sanitizedHtmlFromRaw(message.raw) : undefined;

    for (const recipientEmail of message.recipients) {
      const domain = normalizeDomain(recipientEmail.split('@')[1] ?? '');
      if (domain.length === 0 || !recipientEmail.includes('@')) {
        signale.warn('[INBOUND] Invalid recipient email format:', recipientEmail);
        continue;
      }
      // A domain can be verified in more than one project when users are members of both.
      const domainRecords = await prisma.domain.findMany({
        where: {domain, verified: true},
        include: {project: true},
      });

      if (domainRecords.length === 0) {
        signale.info(`[INBOUND] No verified domain found for: ${domain}`);
        continue;
      }

      for (const domainRecord of domainRecords) {
        const limitCheck = await BillingLimitService.checkLimit(domainRecord.projectId, EmailSourceType.INBOUND);
        if (!limitCheck.allowed) {
          signale.warn(`[INBOUND] Blocked for project ${domainRecord.project.name}: ${limitCheck.message}`);
          continue;
        }

        if (!message.senderEmail) {
          signale.warn('[INBOUND] Message has no sender, skipping');
          continue;
        }

        const contact = await ContactService.upsert(domainRecord.projectId, message.senderEmail, undefined, true);

        const inboundEmail = await prisma.email.create({
          data: {
            projectId: domainRecord.projectId,
            contactId: contact.id,
            subject: message.subject || '(No subject)',
            body: htmlBody || '',
            from: recipientEmail,
            sourceType: EmailSourceType.INBOUND,
            status: EmailStatus.RECEIVED,
            deliveredAt: new Date(message.timestamp || Date.now()),
          },
        });

        await BillingLimitService.incrementUsage(domainRecord.projectId, EmailSourceType.INBOUND);
        await BillingLimitService.recordSent(domainRecord.projectId, EmailSourceType.INBOUND);

        if (domainRecord.project.customer) {
          await MeterService.recordEmailSent(domainRecord.project.customer, 1, `email_${inboundEmail.id}`);
        }

        await EventService.trackEvent(domainRecord.projectId, 'email.received', contact.id, inboundEmail.id, {
          messageId: message.messageId,
          from: message.senderEmail,
          fromHeader: message.senderFromHeader ?? message.senderEmail,
          to: recipientEmail,
          subject: message.subject,
          timestamp: message.timestamp,
          recipients: message.recipients,
          hasContent: !!message.raw,
          body: htmlBody,
          ...message.extraEventData,
        });

        stored += 1;
        signale.success(
          `[INBOUND] email.received for ${message.senderEmail} → ${recipientEmail} (project: ${domainRecord.project.name})`,
        );
      }
    }

    return stored;
  }
}
