import {EmailStatus} from '@plunk/db';

/**
 * How much a status is allowed to outrank the one already on the row.
 *
 * Delivery events arrive with no ordering guarantee. Without a precedence the last event
 * wins, and "opened, then reported as spam" lands as often as not in the order that leaves
 * the row reading OPENED with `complainedAt` set.
 *
 * Complaints outrank bounces because a recipient who reported the mail is the more useful
 * fact about that email. Statuses not listed here (PENDING, SENDING, FAILED, RECEIVED) are
 * unranked: a real outcome replaces them, and FAILED cannot walk a later status backwards.
 */
const STATUS_RANK: Partial<Record<EmailStatus, number>> = {
  [EmailStatus.SENT]: 1,
  [EmailStatus.DELIVERED]: 2,
  [EmailStatus.OPENED]: 3,
  [EmailStatus.CLICKED]: 4,
  [EmailStatus.BOUNCED]: 5,
  [EmailStatus.COMPLAINED]: 6,
};

/**
 * The status to write, or `undefined` to leave the column as it is.
 *
 * Undefined rather than the current value so the caller can hand the result straight to
 * Prisma, which reads `undefined` as "don't touch this column".
 */
export function nextStatus(current: EmailStatus, incoming?: EmailStatus): EmailStatus | undefined {
  if (!incoming) {
    return undefined;
  }

  const currentRank = STATUS_RANK[current] ?? 0;
  const incomingRank = STATUS_RANK[incoming] ?? 0;

  return incomingRank >= currentRank ? incoming : undefined;
}

/**
 * Write FAILED only while the row has not moved past SENT.
 *
 * FAILED is unranked, so `nextStatus` would refuse to put it over SENT (rank 1 beats rank 0).
 * A Kumo bounce that will not be retried still has to leave that row FAILED. It must not
 * walk DELIVERED, OPENED, CLICKED, BOUNCED, or COMPLAINED backwards.
 */
export function failedStatus(current: EmailStatus): EmailStatus | undefined {
  const currentRank = STATUS_RANK[current] ?? 0;
  const sentRank = STATUS_RANK[EmailStatus.SENT] ?? 1;
  return currentRank <= sentRank ? EmailStatus.FAILED : undefined;
}
