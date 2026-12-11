import signale from 'signale';

import {TRACKING_SECRET} from '../app/constants.js';
import {prisma} from '../database/prisma.js';

import {ContactService} from './ContactService.js';
import {verifyUnsubscribeLocalPart} from './TrackingService.js';

/**
 * Unsubscribe by email: the `mailto:` entry of List-Unsubscribe (RFC 2369).
 *
 * On the MTA path the header lists `unsub+<signed email id>@<MAIL FROM host>`. That host's
 * MX is the MTA, which forwards the message to the inbound webhook like any other mail. The
 * webhook hands every recipient to {@link MailUnsubscribeService.split} first; addresses
 * that verify unsubscribe the email's contact and are not stored as inbound mail.
 */
export class MailUnsubscribeService {
  /** Email ids for recipients that are signed unsubscribe addresses, and the remaining recipients. */
  public static split(recipients: string[]): {emailIds: string[]; rest: string[]} {
    const emailIds: string[] = [];
    const rest: string[] = [];
    for (const recipient of recipients) {
      const local = recipient.slice(0, Math.max(recipient.lastIndexOf('@'), 0));
      if (!local.toLowerCase().startsWith('unsub+')) {
        rest.push(recipient);
        continue;
      }
      // A forged or stale unsub+ address is dropped, not stored as a message to the project.
      const emailId = TRACKING_SECRET ? verifyUnsubscribeLocalPart(TRACKING_SECRET, local) : null;
      if (emailId) {
        emailIds.push(emailId);
      } else {
        signale.warn(`[UNSUBSCRIBE] Ignoring an unsubscribe address that does not verify: ${recipient}`);
      }
    }
    return {emailIds, rest};
  }

  /**
   * Unsubscribe the contact of each email. Returns how many contacts changed. A contact that
   * already opted out is left alone, so a resent message does not fire a second event.
   */
  public static async unsubscribe(emailIds: string[]): Promise<number> {
    let changed = 0;
    for (const emailId of new Set(emailIds)) {
      const email = await prisma.email.findUnique({
        where: {id: emailId},
        select: {contactId: true, contact: {select: {subscribed: true}}},
      });
      if (email?.contact.subscribed) {
        await ContactService.unsubscribe(email.contactId, {emailId});
        changed += 1;
      }
    }
    return changed;
  }
}
