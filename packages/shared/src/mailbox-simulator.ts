/**
 * Mailbox simulators. Mail addressed here never reaches a real inbox.
 *
 * SES answers `bounce@`, `complaint@`, `success@`, `ooto@`, and `suppressionlist@` on
 * `simulator.amazonses.com`. Kumo answers `success@`, `bounce@`, and `complaint@` on
 * `simulator.kumo.invalid` from the MTA policy. Both stay out of bounce and complaint rates.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html
 */
export const MAILBOX_SIMULATOR_DOMAIN = 'simulator.amazonses.com';
export const KUMO_SIMULATOR_DOMAIN = 'simulator.kumo.invalid';

const SIMULATOR_DOMAINS = new Set([MAILBOX_SIMULATOR_DOMAIN, KUMO_SIMULATOR_DOMAIN]);

/**
 * Whether an address belongs to a mailbox simulator.
 *
 * Matching is on the exact domain, so labelled addresses such as
 * `bounce+test@simulator.amazonses.com` -- the documented way to tell several simulated
 * bounces apart -- are recognised, while a lookalike domain that merely ends in the same
 * text (`simulator.amazonses.com.example.org`) is not.
 */
export function isMailboxSimulatorAddress(address: string | null | undefined): boolean {
  if (!address) {
    return false;
  }

  const at = address.lastIndexOf('@');

  if (at === -1) {
    return false;
  }

  return SIMULATOR_DOMAINS.has(address.slice(at + 1).trim().toLowerCase());
}
