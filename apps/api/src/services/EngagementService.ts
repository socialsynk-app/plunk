import {EmailStatus} from '@plunk/db';
import signale from 'signale';

import {prisma} from '../database/prisma.js';
import {CampaignService} from './CampaignService.js';
import {nextStatus} from './emailStatus.js';
import {EventService} from './EventService.js';

export type EngagementKind = 'open' | 'click';

/**
 * Record one open or click from Emailmile's own tracking routes.
 *
 * This is the same write the SNS `Open` and `Click` branches make: first-seen timestamp,
 * counter, status through `nextStatus` so a complaint is never walked back to OPENED, the
 * campaign stats dirty bit, and the `email.open` / `email.click` event (the names the SES path and analytics use) that resumes
 * workflows. Counters use an atomic increment because pixels are fetched concurrently.
 *
 * @returns false when the email does not exist or was never sent
 */
export async function recordEngagement(emailId: string, kind: EngagementKind, link?: string): Promise<boolean> {
  const email = await prisma.email.findUnique({
    where: {id: emailId},
    select: {
      id: true,
      projectId: true,
      contactId: true,
      campaignId: true,
      templateId: true,
      sourceType: true,
      subject: true,
      from: true,
      fromName: true,
      messageId: true,
      status: true,
      sentAt: true,
      openedAt: true,
      clickedAt: true,
      opens: true,
      clicks: true,
    },
  });

  if (!email?.sentAt) {
    return false;
  }

  const now = new Date();
  const isOpen = kind === 'open';
  const firstSeen = isOpen ? !email.openedAt : !email.clickedAt;
  const incoming = isOpen ? EmailStatus.OPENED : EmailStatus.CLICKED;

  const updated = await prisma.email.update({
    where: {id: email.id},
    data: isOpen
      ? {opens: {increment: 1}, ...(firstSeen ? {openedAt: now} : {}), status: nextStatus(email.status, incoming)}
      : {clicks: {increment: 1}, ...(firstSeen ? {clickedAt: now} : {}), status: nextStatus(email.status, incoming)},
    select: {opens: true, clicks: true, openedAt: true, clickedAt: true},
  });

  if (email.campaignId) {
    await CampaignService.markStatsDirty(email.campaignId);
  }

  const base = {
    subject: email.subject,
    from: email.from,
    fromName: email.fromName,
    messageId: email.messageId,
    emailId: email.id,
    templateId: email.templateId,
    campaignId: email.campaignId,
    sourceType: email.sourceType,
  };

  const eventData = isOpen
    ? {...base, openedAt: (updated.openedAt ?? now).toISOString(), opens: updated.opens, isFirstOpen: firstSeen}
    : {
        ...base,
        link,
        clickedAt: (updated.clickedAt ?? now).toISOString(),
        clicks: updated.clicks,
        isFirstClick: firstSeen,
      };

  await EventService.trackEvent(
    email.projectId,
    isOpen ? 'email.open' : 'email.click',
    email.contactId,
    email.id,
    eventData,
  );

  signale.success(`[TRACKING] ${kind} recorded for email ${email.id}`);
  return true;
}
