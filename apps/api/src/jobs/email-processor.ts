/**
 * Background Job: Email Processor
 * Processes individual emails from the queue (for all sources: transactional, campaign, workflow)
 *
 * This is the only send path. `EmailService.sendEmail` used to hold a second copy of it, tested
 * while this one was not, and the two had drifted; it has been removed. The job body is
 * `processEmailJob`, outside the worker, so it can be called and tested without a queue.
 *
 * Scheduled transactional emails (`delivery.at`) arrive here as SCHEDULED when their delayed
 * job fires, or from the scheduled-email sweep when that job was lost.
 */

import {CampaignStatus, EmailStatus, TemplateType} from '@plunk/db';
import {isMailboxSimulatorAddress} from '@plunk/shared';
import type {SendEmailJobData} from '@plunk/types';
import {type Job, Worker} from 'bullmq';
import signale from 'signale';

import {
  DASHBOARD_URI,
  EMAIL_RATE_LIMIT_PER_SECOND,
  EMAIL_WORKER_CONCURRENCY,
  EMAIL_WORKER_MAX_CONCURRENCY,
  MAIL_TRANSPORT,
  TRANSACTIONAL_RATE_LIMIT_PER_SECOND,
  TRANSACTIONAL_WORKER_CONCURRENCY,
} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {billingPlan} from '../services/BillingLimitService.js';
import {CampaignService} from '../services/CampaignService.js';
import {
  bodyHasListManagementLink,
  buildEmailHeaders,
  classifyEmail,
  senderOneClickUrl,
  withSourceEmail,
} from '../services/EmailHeaderService.js';
import {EmailService} from '../services/EmailService.js';
import {EventService} from '../services/EventService.js';
import {MeterService} from '../services/MeterService.js';
import {emailQueue, transactionalEmailQueue} from '../services/QueueService.js';
import {SecurityService} from '../services/SecurityService.js';
import {deliverEmail, kumoUnsubscribeMailto, PermanentSendError} from '../services/MailTransport.js';
import {getSendingQuota} from '../services/SESService.js';
import {ThrottleService} from '../services/ThrottleService.js';

/** A delayed job may fire a little before its time; within this, a scheduled email is due */
const SCHEDULE_TOLERANCE_MS = 5000;

/**
 * Determine the email sending rate limit (emails per second)
 * Priority: ENV variable > AWS SES quota > Safe default (14)
 */
async function getEmailRateLimit(): Promise<number> {
  const DEFAULT_RATE_LIMIT = 14; // AWS SES sandbox limit - safe default

  // If env variable is set, use it (override)
  if (EMAIL_RATE_LIMIT_PER_SECOND !== undefined) {
    signale.info(`[EMAIL-PROCESSOR] Using rate limit from environment: ${EMAIL_RATE_LIMIT_PER_SECOND} emails/second`);
    return EMAIL_RATE_LIMIT_PER_SECOND;
  }

  // Kumo's shaping file is the real cap. The worker only needs a local concurrency bound.
  if (MAIL_TRANSPORT === 'kumo') {
    signale.info('[EMAIL-PROCESSOR] Kumo shaping is the delivery cap. Using 10 emails/second locally.');
    return 10;
  }

  // Try to fetch from AWS SES
  signale.info('[EMAIL-PROCESSOR] Fetching rate limit from AWS SES...');
  const quota = await getSendingQuota();

  if (quota) {
    signale.info(
      `[EMAIL-PROCESSOR] AWS SES quota: ${quota.maxSendRate} emails/second (${quota.sentLast24Hours}/${quota.max24HourSend} emails sent today)`,
    );
    return quota.maxSendRate;
  }

  // Fallback to safe default
  signale.warn(`[EMAIL-PROCESSOR] Failed to fetch AWS quota, using safe default: ${DEFAULT_RATE_LIMIT} emails/second`);
  return DEFAULT_RATE_LIMIT;
}

/**
 * Derive worker concurrency from the rate limit so a higher SES quota actually
 * translates into higher throughput. The mean job duration is ~0.5s (Prisma
 * reads + HTML compile + SES call + writes), so `rate * 0.5` gives ~2× headroom
 * over the per-second cap. Clamped to keep sandbox accounts useful and to
 * protect the Prisma pool on very large quotas.
 */
function deriveWorkerConcurrency(rateLimit: number): number {
  if (EMAIL_WORKER_CONCURRENCY !== undefined) {
    return EMAIL_WORKER_CONCURRENCY;
  }

  const TARGET_JOB_SECONDS = 0.5;
  const MIN_CONCURRENCY = 5;
  const derived = Math.ceil(rateLimit * TARGET_JOB_SECONDS);
  return Math.max(MIN_CONCURRENCY, Math.min(derived, EMAIL_WORKER_MAX_CONCURRENCY));
}

/**
 * Send one email. Exported so it can be tested without a queue; the worker below is a thin
 * wrapper around it.
 */
export interface EmailJobAttempt {
  /** 1-based attempt number. */
  attempt: number;
  maxAttempts: number;
}

/** Called directly (tests, sweeps) this is a single, final attempt. */
const SINGLE_ATTEMPT: EmailJobAttempt = {attempt: 1, maxAttempts: 1};

export async function processEmailJob(emailId: string, attempt: EmailJobAttempt = SINGLE_ATTEMPT): Promise<void> {
  const email = await prisma.email.findUnique({
    where: {id: emailId},
    include: {
      contact: true,
      project: true,
      template: {select: {type: true}},
      campaign: {select: {type: true, status: true}},
    },
  });

  // A missing row is now an expected outcome rather than an error: cancelling a
  // campaign before it sent anything deletes its unsent emails in the background,
  // and every job already queued for them arrives here to find nothing. Throwing
  // would put each one through three retries and into the failed set -- millions
  // of executions for a large campaign, burying real failures. There is nothing to
  // send and nothing to record, so the job is simply done.
  if (!email) {
    signale.warn(`[EMAIL-PROCESSOR] Email ${emailId} no longer exists, skipping`);
    return;
  }

  if (email.status === EmailStatus.SCHEDULED) {
    // Promote it only if it is still scheduled and due. A cancelled email, or one moved later
    // (whose own job is still waiting), leaves this job nothing to do. The update decides, so
    // the original job and a sweep job arriving together cannot both send it.
    const promoted = await prisma.email.updateMany({
      where: {
        id: emailId,
        status: EmailStatus.SCHEDULED,
        scheduledFor: {lte: new Date(Date.now() + SCHEDULE_TOLERANCE_MS)},
      },
      data: {status: EmailStatus.PENDING},
    });

    if (promoted.count === 0) {
      return;
    }

    // The send was accepted while the contact was subscribed. A marketing template must not
    // reach someone who unsubscribed while it waited.
    if (email.template?.type === TemplateType.MARKETING && !email.contact.subscribed) {
      await prisma.email.update({
        where: {id: emailId},
        data: {status: EmailStatus.CANCELLED, error: 'Contact unsubscribed before the scheduled time'},
      });
      await ThrottleService.releaseForEmail(emailId);
      return;
    }
  } else if (email.status === EmailStatus.SENDING && attempt.attempt > 1 && !email.sentAt) {
    // A previous attempt of this job failed after marking the row SENDING and before the
    // mail server accepted it. That attempt rethrew so this retry could send it.
  } else if (email.status !== EmailStatus.PENDING) {
    return;
  }

  // A campaign that was cancelled (or reverted to draft) after this job was
  // queued must not keep sending. `CampaignService.processBatch` stops the batch
  // chain on its own status check, but the per-email jobs it already created are
  // in this queue and would otherwise ship regardless -- which is what made a
  // cancel of a SENDING campaign a relabel rather than a stop. Marking the email
  // FAILED rather than deleting it keeps the row that `cancel` counts when it
  // decides whether the campaign is still reversible.
  if (email.campaign && email.campaign.status !== CampaignStatus.SENDING) {
    signale.warn(
      `[EMAIL-PROCESSOR] Campaign ${email.campaignId} is ${email.campaign.status}, skipping email ${emailId}`,
    );
    await prisma.email.update({
      where: {id: emailId},
      data: {
        status: EmailStatus.FAILED,
        error: `Campaign ${email.campaign.status.toLowerCase()}`,
      },
    });

    // No `finalizeIfDone` here: it only advances a campaign that is still
    // SENDING, and this branch runs precisely when it is not.
    return;
  }

  // Check if project is disabled
  if (email.project.disabled) {
    signale.warn(`[EMAIL-PROCESSOR] Project ${email.projectId} is disabled, cancelling email ${emailId}`);
    await prisma.email.update({
      where: {id: emailId},
      data: {
        status: EmailStatus.FAILED,
        error: 'Project is disabled',
      },
    });
    await ThrottleService.releaseForEmail(emailId);

    // Cancelled emails are terminal for the campaign — finalize so it doesn't
    // stay stuck in SENDING forever waiting on emails that will never be sent.
    if (email.campaignId) {
      await CampaignService.finalizeIfDone(email.campaignId);
    }
    return;
  }

  // An operator can disable a single sending domain without disabling the project.
  const fromDomain = email.from.split('@')[1]?.toLowerCase();
  if (fromDomain) {
    const disabledDomain = await prisma.domain.findFirst({
      where: {domain: {equals: fromDomain, mode: 'insensitive'}, projectId: email.projectId, disabled: true},
      select: {id: true},
    });
    if (disabledDomain) {
      signale.warn(`[EMAIL-PROCESSOR] Domain ${fromDomain} is disabled, failing email ${emailId}`);
      await prisma.email.update({
        where: {id: emailId},
        data: {status: EmailStatus.FAILED, error: 'Sending domain is disabled'},
      });
      await ThrottleService.releaseForEmail(emailId);
      if (email.campaignId) {
        await CampaignService.finalizeIfDone(email.campaignId);
      }
      return;
    }
  }

  try {
    // Update status to sending
    await prisma.email.update({
      where: {id: emailId},
      data: {status: EmailStatus.SENDING},
    });

    // Format template variables in subject and body
    const contactData = (email.contact.data as Record<string, unknown>) || {};
    const formattedEmail = EmailService.format({
      subject: email.subject,
      body: email.body,
      data: {
        email: email.contact.email,
        ...contactData,
        data: contactData,
        unsubscribeUrl: withSourceEmail(`${DASHBOARD_URI}/unsubscribe/${email.contact.id}`, emailId),
        subscribeUrl: withSourceEmail(`${DASHBOARD_URI}/subscribe/${email.contact.id}`, emailId),
        manageUrl: withSourceEmail(`${DASHBOARD_URI}/manage/${email.contact.id}`, emailId),
      },
    });

    // Classify the email once: it decides both the unsubscribe footer and the
    // standards-based headers below.
    const emailClass = classifyEmail({
      sourceType: email.sourceType,
      templateType: email.template?.type,
      campaignType: email.campaign?.type,
    });

    // Compile HTML with unsubscribe footer and badge.
    // Only marketing emails get the Plunk unsubscribe footer.
    const compiledHtml = EmailService.compile({
      content: formattedEmail.body,
      contact: email.contact,
      project: email.project,
      includeUnsubscribe: emailClass === 'marketing',
      sourceEmailId: emailId,
    });

    // Use fromName from database if available, otherwise fall back to project name
    // The 'from' field in the database is just the email address
    const fromName = email.fromName || email.project.name;
    const fromEmail = email.from;

    // Parse custom headers from JSON
    const customHeaders =
      email.headers && typeof email.headers === 'object' && !Array.isArray(email.headers)
        ? (email.headers as Record<string, string>)
        : undefined;

    // Check for custom recipient override in headers
    const recipientEmail = customHeaders?.['X-Plunk-Recipient-Override'] || email.contact.email;

    // Remove internal headers before sending
    const publicHeaders = customHeaders ? {...customHeaders} : undefined;
    if (publicHeaders && 'X-Plunk-Recipient-Override' in publicHeaders) {
      delete publicHeaders['X-Plunk-Recipient-Override'];
    }

    // Build the outbound headers: standards-based defaults for the email class
    // plus any caller-supplied headers (which override the defaults).
    const outboundHeaders = buildEmailHeaders({
      emailClass,
      isCampaign: email.campaignId != null,
      hasListManagementLink: bodyHasListManagementLink(compiledHtml, email.contact.id),
      senderUnsubscribeUrl: senderOneClickUrl(compiledHtml),
      unsubscribeId: email.contact.id,
      sourceEmailId: emailId,
      unsubscribeMailto: MAIL_TRANSPORT === 'kumo' ? kumoUnsubscribeMailto(fromEmail, emailId) : undefined,
      customHeaders: publicHeaders,
    });

    // Build recipient with name if available
    const recipient: {name?: string; email: string} | string = email.toName
      ? {name: email.toName, email: recipientEmail}
      : recipientEmail;

    // Determine tracking based on project settings and email type
    const shouldTrack = EmailService.shouldTrackEmail(email.project.tracking, email.sourceType);

    // Check for phishing/dangerous content before sending
    const phishingCheck = await SecurityService.checkPhishingContent(
      email.projectId,
      email.project.name,
      email.from,
      formattedEmail.subject,
      compiledHtml,
    );

    if (phishingCheck.shouldDisable) {
      // Disable project immediately
      await SecurityService.disableProjectForPhishing(
        email.projectId,
        formattedEmail.subject,
        phishingCheck.confidence,
        'Phishing content detected',
      );

      // Mark email as failed
      await prisma.email.update({
        where: {id: emailId},
        data: {
          status: EmailStatus.FAILED,
          error: 'This email could not be sent. The project has been disabled. Please contact support.',
        },
      });
      await ThrottleService.releaseForEmail(emailId);

      throw new Error(`Project ${email.projectId} has been disabled due to a policy violation`);
    }

    const result = await deliverEmail({
      from: {
        name: fromName,
        email: fromEmail,
      },
      to: typeof recipient === 'string' ? [recipient] : [{name: recipient.name, email: recipient.email}],
      content: {
        subject: formattedEmail.subject,
        html: compiledHtml,
      },
      reply: email.replyTo || undefined,
      headers: outboundHeaders,
      tracking: shouldTrack,
      attachments: email.attachments as {filename: string; content: string; contentType: string}[] | null,
      tenant: email.projectId,
      campaign: emailClass === 'transactional' ? 'transactional' : 'marketing',
      plunkEmailId: emailId,
      plan: billingPlan(email.project),
    });

    // Mark as sent.
    //
    // Guarded on `sentAt` still being null so the campaign counter below is only
    // incremented by the run that actually stamped it. A job retried after the MTA
    // accepted the message would otherwise count the same email twice.
    //
    // A Kumo webhook can land before this write and move the row to DELIVERED (or
    // further). The first update claims the send only while the row is still
    // pre-delivery. If the webhook already advanced the status, the second update
    // stamps `sentAt` and the message id without touching status.
    const sentAt = new Date();
    const simulated = isMailboxSimulatorAddress(recipientEmail);
    const claimed = await prisma.email.updateMany({
      where: {
        id: emailId,
        sentAt: null,
        status: {in: [EmailStatus.PENDING, EmailStatus.SCHEDULED, EmailStatus.SENDING]},
      },
      data: {
        status: EmailStatus.SENT,
        sentAt,
        messageId: result.messageId,
        // Stamped here, and only here, because this is the one place that knows the
        // address the MTA was actually given -- `recipientEmail` above, which is the
        // override header when one is set and the contact's address otherwise.
        simulated,
      },
    });
    const marked =
      claimed.count > 0
        ? claimed
        : await prisma.email.updateMany({
            where: {id: emailId, sentAt: null},
            data: {
              sentAt,
              messageId: result.messageId,
              simulated,
            },
          });

    // Zero rows means another run already stamped this email -- SES accepted the
    // message, then the job was retried. Everything below sends a second signal
    // for one delivery (a duplicate `email.sent` re-triggers workflows), so stop
    // here rather than replaying it. Finalization still runs: this email is
    // terminal either way, and the campaign must not be left stuck in SENDING.
    if (marked.count === 0) {
      signale.warn(`[EMAIL-PROCESSOR] Email ${emailId} was already marked sent, skipping duplicate side effects`);

      if (email.campaignId) {
        await CampaignService.finalizeIfDone(email.campaignId);
      }

      return;
    }

    // A throttled notification's window runs from when the recipient actually got it
    await ThrottleService.anchorToSend(emailId, sentAt);

    if (email.campaignId) {
      await CampaignService.countCampaignSent(email.campaignId);
    }

    // Record usage for billing (pay-per-email)
    // Uses email ID as idempotency key to prevent double-charging on retries
    // Charge 2 emails if attachments are present
    if (email.project.customer) {
      const hasAttachments = email.attachments && Array.isArray(email.attachments) && email.attachments.length > 0;
      const emailCount = hasAttachments ? 2 : 1;
      await MeterService.recordEmailSent(email.project.customer, emailCount, `email_${emailId}`);
    }

    // Track event (this will trigger workflows)
    await EventService.trackEvent(email.projectId, 'email.sent', email.contactId, email.id, {
      subject: formattedEmail.subject,
      from: email.from,
      fromName: email.fromName,
      messageId: result.messageId,
      emailId: email.id,
      templateId: email.templateId,
      campaignId: email.campaignId,
      sourceType: email.sourceType,
      sentAt: new Date().toISOString(),
    });

    if (email.campaignId) {
      await CampaignService.finalizeIfDone(email.campaignId);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const permanent = error instanceof PermanentSendError;
    const isLastAttempt = permanent || attempt.attempt >= attempt.maxAttempts;

    // An error after the mail server accepted the message (a counter or event write) must not
    // re-send it or mark it FAILED. `sentAt` is stamped right after acceptance.
    const current = await prisma.email.findUnique({where: {id: emailId}, select: {sentAt: true, status: true}});
    if (current?.sentAt) {
      signale.error(`[EMAIL-PROCESSOR] Post-send step failed for email ${emailId}, not retrying:`, error);
      return;
    }
    // Something else (cancel, project disable, phishing check) already made it terminal.
    if (current && current.status !== EmailStatus.SENDING && current.status !== EmailStatus.PENDING) {
      throw error;
    }

    if (!isLastAttempt) {
      // Keep it sendable: the next attempt picks it up. The error is kept for visibility.
      signale.warn(
        `[EMAIL-PROCESSOR] Send attempt ${attempt.attempt}/${attempt.maxAttempts} for email ${emailId} failed, will retry: ${message}`,
      );
      await prisma.email.update({
        where: {id: emailId},
        data: {status: EmailStatus.PENDING, error: message},
      });
      throw error;
    }

    signale.error(`[EMAIL-PROCESSOR] Failed to send email ${emailId} after ${attempt.attempt} attempt(s):`, error);
    await prisma.email.update({
      where: {id: emailId},
      data: {status: EmailStatus.FAILED, error: message},
    });

    // It never reached the recipient, so it must not hold back the next send of its notification.
    await ThrottleService.releaseForEmail(emailId);

    if (email.campaignId) {
      await CampaignService.finalizeIfDone(email.campaignId);
    }

    if (permanent) {
      // Retrying cannot help. Returning ends the job instead of burning the remaining attempts.
      return;
    }
    throw error;
  }
}

function attachLogging(worker: Worker<SendEmailJobData>, label: string): Worker<SendEmailJobData> {
  worker.on('completed', job => {
    signale.info(`[${label}] Job ${job.id} completed`);
  });
  worker.on('failed', (job, err) => {
    signale.error(`[${label}] Job ${job?.id} failed (attempt ${job?.attemptsMade ?? '?'}):`, err.message);
  });
  worker.on('error', err => {
    signale.error(`[${label}] Worker error:`, err);
  });
  return worker;
}

function runJob(job: Job<SendEmailJobData>): Promise<void> {
  return processEmailJob(job.data.emailId, {
    attempt: job.attemptsMade + 1,
    maxAttempts: job.opts.attempts ?? 1,
  });
}

/** Campaign and workflow mail, at EMAIL_RATE_LIMIT_PER_SECOND. */
export async function createEmailWorker() {
  // Fetch the rate limit (from env, AWS, or default)
  const rateLimit = await getEmailRateLimit();
  const concurrency = deriveWorkerConcurrency(rateLimit);
  signale.info(`[EMAIL-PROCESSOR] Worker concurrency: ${concurrency} (rate limit: ${rateLimit}/s)`);
  const worker = new Worker<SendEmailJobData>(emailQueue.name, runJob, {
    connection: emailQueue.opts.connection,
    concurrency,
    limiter: {
      max: rateLimit,
      duration: 1000,
    },
  });

  return attachLogging(worker, 'EMAIL-PROCESSOR');
}

/**
 * Transactional mail, on its own queue and limit so it never waits behind a campaign.
 * Jobs queued on the shared queue before this split still drain through the worker above.
 */
export function createTransactionalEmailWorker() {
  signale.info(
    `[EMAIL-TRANSACTIONAL] Worker concurrency: ${TRANSACTIONAL_WORKER_CONCURRENCY} (rate limit: ${TRANSACTIONAL_RATE_LIMIT_PER_SECOND}/s)`,
  );
  const worker = new Worker<SendEmailJobData>(transactionalEmailQueue.name, runJob, {
    connection: transactionalEmailQueue.opts.connection,
    concurrency: TRANSACTIONAL_WORKER_CONCURRENCY,
    limiter: {
      max: TRANSACTIONAL_RATE_LIMIT_PER_SECOND,
      duration: 1000,
    },
  });

  return attachLogging(worker, 'EMAIL-TRANSACTIONAL');
}
