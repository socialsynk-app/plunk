/** Mailbox provider groups used by deliverability views and alert rules. */
export const PROVIDER_GROUPS = ['gmail', 'yahoo', 'microsoft', 'apple', 'aol', 'other'] as const;
export type ProviderGroup = (typeof PROVIDER_GROUPS)[number];

const EXACT: Record<string, ProviderGroup> = {
  'gmail.com': 'gmail',
  'googlemail.com': 'gmail',
  'outlook.com': 'microsoft',
  'hotmail.com': 'microsoft',
  'live.com': 'microsoft',
  'msn.com': 'microsoft',
  'passport.com': 'microsoft',
  'icloud.com': 'apple',
  'me.com': 'apple',
  'mac.com': 'apple',
  'aol.com': 'aol',
  'aim.com': 'aol',
};

/** Map a recipient domain to its mailbox provider group. Google Workspace and custom domains are 'other': the domain alone does not reveal the host. */
export function providerGroup(domain: string | null | undefined): ProviderGroup {
  const d = (domain ?? '').trim().toLowerCase();
  if (!d) return 'other';
  const exact = EXACT[d];
  if (exact) return exact;
  if (/^yahoo\.[a-z.]+$/.test(d) || d === 'ymail.com' || d === 'rocketmail.com' || d === 'att.net') return 'yahoo';
  if (/^(hotmail|outlook|live)\.[a-z.]+$/.test(d)) return 'microsoft';
  return 'other';
}
