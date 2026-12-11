import type {AdminBounceExplanation, ProviderGroupKey} from '@plunk/types';

/**
 * A static knowledge base of bounce and deferral codes. Entries are matched in order, the
 * first hit wins, so specific entries come before generic ones. It is guidance, not proof:
 * `match` runs against "<enhancedCode> <smtpCode> <response>".
 *
 * Sources: Microsoft Learn (Exchange Online NDRs), Yahoo sender hub (error categories),
 * Google and Apple sender guidance, RFC 3463. Entries marked "unverified" in `explanation`
 * come from operator experience rather than a published provider page.
 */
interface KbEntry {
  id: string;
  match: RegExp;
  provider?: ProviderGroupKey;
  title: string;
  explanation: string;
  likelyCause: string;
  fix: string;
  severity: AdminBounceExplanation['severity'];
}

export const KNOWLEDGE_BASE: KbEntry[] = [
  // ------------------------------------------------------------------ blocklists
  {
    id: 'spamhaus',
    match: /spamhaus|\bzen\.|\bsbl\b|\bxbl\b|\bpbl\b|\bdbl\b/i,
    title: 'Sending IP or domain is on a Spamhaus list',
    explanation: 'The receiving server refused the message because the IP or domain is listed by Spamhaus.',
    likelyCause: 'Spam complaints, a compromised account, sending to purchased lists, or (PBL) an IP that should not send mail directly.',
    fix: 'Look up the IP or domain on check.spamhaus.org, read the listing reason, stop the offending traffic, then request removal. Pause the affected project until it is delisted.',
    severity: 'critical',
  },
  {
    id: 'barracuda',
    match: /barracuda|b\.barracudacentral/i,
    title: 'Sending IP is on the Barracuda blocklist',
    explanation: 'The receiving server uses the Barracuda Reputation Block List and your IP is listed.',
    likelyCause: 'High spam volume or complaints from this IP, or an IP with a poor history.',
    fix: 'Check the IP at barracudacentral.org/lookups, fix the cause, then use their removal request form.',
    severity: 'critical',
  },
  {
    id: 'spamcop',
    match: /spamcop/i,
    title: 'Sending IP is on SpamCop',
    explanation: 'The IP is listed by SpamCop after user reports.',
    likelyCause: 'Recipients reported your mail as spam. SpamCop listings expire by themselves, usually within a day or so, if the reports stop.',
    fix: 'Reduce volume to engaged recipients, confirm opt-in, and wait for the listing to expire.',
    severity: 'warn',
  },
  // ------------------------------------------------------------------ Gmail
  {
    id: 'gmail-4.7.28',
    match: /\b4\.7\.28\b/,
    provider: 'gmail',
    title: 'Gmail is rate limiting unusual volume',
    explanation: 'Gmail saw an unusual rate of mail from this IP and is temporarily deferring it.',
    likelyCause: 'A sudden volume jump, a cold or new IP, or a list with poor engagement.',
    fix: 'Let the queue retry. Slow the send rate to Gmail, keep warm-up caps, and send to engaged recipients first. Check Postmaster Tools spam rate.',
    severity: 'warn',
  },
  {
    id: 'gmail-5.7.26',
    match: /\b5\.7\.26\b/,
    provider: 'gmail',
    title: 'Gmail requires authentication (SPF/DKIM/DMARC)',
    explanation: 'The message did not pass the authentication checks Gmail requires, so it was rejected.',
    likelyCause: 'Missing or misaligned SPF or DKIM, or a DMARC policy the message fails.',
    fix: 'Verify the domain: SPF and DKIM records published, the DKIM d= or the Return-Path aligned with the From domain, and a DMARC record present.',
    severity: 'critical',
  },
  {
    id: 'gmail-5.7.25',
    match: /\b5\.7\.25\b/,
    title: 'Sending IP has no reverse DNS (PTR)',
    explanation: 'The receiver requires the sending IP to have a PTR record that resolves back to the same IP.',
    likelyCause: 'No PTR set at the hosting provider, or the PTR hostname does not resolve to the IP.',
    fix: 'Set reverse DNS for the IP at the host to the MTA hostname, and make sure that hostname has a matching A record.',
    severity: 'critical',
  },
  {
    id: 'gmail-421-4.7.0',
    match: /\b421\b.*\b4\.7\.0\b.*(rate limit|try again later|unusual|suspicious)/i,
    provider: 'gmail',
    title: 'Gmail temporarily deferred the message',
    explanation: 'Gmail asked the sender to retry later because of rate limiting or a suspicious signal.',
    likelyCause: 'Volume spike or low reputation on the IP or domain.',
    fix: 'Retry happens automatically. If deferrals persist for more than a day, lower volume and review Postmaster Tools.',
    severity: 'warn',
  },
  {
    id: 'gmail-5.7.1',
    match: /\b5\.7\.1\b.*(unsolicited|suspicious|low reputation|gmail)/i,
    provider: 'gmail',
    title: 'Gmail rejected the message as likely spam',
    explanation: 'Gmail judged the message or the sender as likely unsolicited, usually from low reputation.',
    likelyCause: 'Low IP or domain reputation, spammy content or links, high complaint rate.',
    fix: 'Check Postmaster Tools, reduce volume to engaged recipients, review content and links, confirm SPF/DKIM/DMARC.',
    severity: 'critical',
  },
  // ------------------------------------------------------------------ Yahoo / AOL
  {
    id: 'yahoo-ts',
    match: /\bTSS\d{2}\b|\[TS\d+\]/i,
    provider: 'yahoo',
    title: 'Yahoo temporarily deferred the message',
    explanation:
      "Yahoo's TS-prefixed codes (for example TSS04, TSS09) mark a temporary deferral caused by complaints, spam traits, poor IP or subnet reputation, or unusual traffic. The exact meaning of each tag is not in Yahoo's public text, so treat it as a reputation or volume signal.",
    likelyCause: 'Complaints from Yahoo users, a fast ramp-up on a new IP, or poor list quality.',
    fix: 'Slow down to Yahoo, send only to engaged recipients, keep SPF, DKIM and DMARC aligned, and if it lasts more than 48 hours submit a Yahoo Sender Support request with the log lines.',
    severity: 'warn',
  },
  {
    id: 'yahoo-ph',
    match: /\[PH\d+\]/i,
    provider: 'yahoo',
    title: 'Yahoo blocked the content',
    explanation: 'Yahoo refused the message for policy reasons tied to its content, such as malware, phishing or links to them.',
    likelyCause: 'Bad links or attachments in the message, or an abused account sending on your behalf.',
    fix: 'Inspect recent outbound mail from the sender for abuse, remove flagged links, secure the account.',
    severity: 'critical',
  },
  {
    id: 'yahoo-421-4.7.0',
    match: /\b421\b.*\b4\.7\.0\b/,
    provider: 'yahoo',
    title: 'Yahoo is deferring mail',
    explanation: 'A temporary 421 4.7.0 from Yahoo, typically volume or complaint related.',
    likelyCause: 'Unexpected volume or user complaints.',
    fix: 'Let retries run, lower the rate, and check complaints on Yahoo traffic.',
    severity: 'warn',
  },
  // ------------------------------------------------------------------ Microsoft
  {
    id: 'ms-s3150',
    match: /S3150/i,
    provider: 'microsoft',
    title: 'Microsoft blocked the sending IP range',
    explanation:
      'Outlook.com rejected the mail and points to the IP network being on its block list (unverified: this code is not on a current public Microsoft page).',
    likelyCause: 'Poor reputation on the IP or a neighbouring range.',
    fix: 'Check the IP in Microsoft SNDS, then use the Outlook.com sender support form to request mitigation after fixing the cause.',
    severity: 'critical',
  },
  {
    id: 'ms-s3140',
    match: /S3140/i,
    provider: 'microsoft',
    title: 'Microsoft rejected the message by policy',
    explanation: 'Outlook.com rejected the message under a policy rule (unverified: meaning inferred from related S31xx codes).',
    likelyCause: 'Reputation or content policy hit.',
    fix: 'Check SNDS and the Outlook.com sender support form, review content and authentication.',
    severity: 'critical',
  },
  {
    id: 'ms-4.7.650',
    match: /\b4\.7\.650\b/,
    provider: 'microsoft',
    title: 'Microsoft rate-limited the IP for reputation',
    explanation: 'Outlook.com is temporarily rate limiting the sending IP because of its reputation (unverified: not on the Exchange Online NDR page).',
    likelyCause: 'New or low-reputation IP, volume spike, or complaints.',
    fix: 'Lower the send rate to Microsoft, keep retries running, and warm the IP slowly. Check SNDS.',
    severity: 'warn',
  },
  {
    id: 'ms-4.7.500',
    match: /\b4\.7\.(500|501|502|[56]\d\d)\b/,
    provider: 'microsoft',
    title: 'Microsoft temporarily restricted sending',
    explanation: 'Microsoft detected suspicious activity and temporarily restricted sending for evaluation. The restriction is normally lifted shortly if the traffic is valid.',
    likelyCause: 'Sudden volume, unusual patterns, or a reputation dip.',
    fix: 'Retry later, reduce volume, and check SNDS if it persists.',
    severity: 'warn',
  },
  {
    id: 'ms-5.7.509',
    match: /\b5\.7\.509\b/,
    provider: 'microsoft',
    title: 'DMARC policy of reject failed',
    explanation: 'The From domain fails DMARC and publishes a policy of reject, so Microsoft refused the mail.',
    likelyCause: 'SPF and DKIM do not align with the From domain.',
    fix: 'Fix SPF or DKIM alignment for the sending domain. Verify the domain and its DKIM record.',
    severity: 'critical',
  },
  {
    id: 'ms-5.7.511',
    match: /\b5\.7\.511\b/,
    provider: 'microsoft',
    title: 'Microsoft banned the sending IP',
    explanation: 'The IP you are sending from was banned. Microsoft says to email delist@microsoft.com with the full NDR code and IP.',
    likelyCause: 'Sustained spam or abuse from this IP.',
    fix: 'Fix the cause, then request delisting through the Microsoft delist portal.',
    severity: 'critical',
  },
  {
    id: 'ms-5.7.606',
    match: /\b5\.7\.(60[6-9]|6[1-4]\d)\b/,
    provider: 'microsoft',
    title: 'Microsoft banned the sending IP',
    explanation: 'Access denied, banned sending IP (5.7.606 to 5.7.649).',
    likelyCause: 'The IP reputation degraded, perhaps through a compromise or malicious traffic.',
    fix: 'Follow email deliverability best practices, then use the Microsoft delist portal.',
    severity: 'critical',
  },
  {
    id: 'ms-5.7.708',
    match: /\b5\.7\.70[5-8]\b/,
    provider: 'microsoft',
    title: 'Microsoft refused traffic from this IP',
    explanation: 'Most of the traffic from this tenant or IP was detected as suspicious, so Microsoft banned sending.',
    likelyCause: 'Compromised accounts, open relay, or low quality traffic.',
    fix: 'Resolve any compromise, then contact Microsoft support and use the delist portal.',
    severity: 'critical',
  },
  {
    id: 'ms-5.7.515',
    match: /\b5\.7\.515\b/,
    provider: 'microsoft',
    title: 'Microsoft sender authentication requirements not met',
    explanation: 'The sending domain does not meet Microsoft requirements for authenticated high-volume mail (SPF, DKIM, DMARC). Unverified: matched from general knowledge.',
    likelyCause: 'Missing DMARC record or unaligned SPF/DKIM.',
    fix: 'Publish SPF, DKIM and a DMARC record with alignment.',
    severity: 'critical',
  },
  {
    id: 'ms-5.7.1',
    match: /\b5\.7\.1\b.*(outlook|hotmail|microsoft|protection\.outlook)/i,
    provider: 'microsoft',
    title: 'Microsoft rejected the message by policy',
    explanation: 'A generic policy rejection from Outlook.com or Microsoft 365.',
    likelyCause: 'Reputation, a blocklist, or content. The text of the response usually has the detail.',
    fix: 'Read the full response, check SNDS and blocklists, and review authentication.',
    severity: 'critical',
  },
  // ------------------------------------------------------------------ Apple
  {
    id: 'apple-cs01',
    match: /\[CS01\]/i,
    provider: 'apple',
    title: 'Apple rejected the message by local policy',
    explanation: 'iCloud Mail refused the message as against its local policy (code CS01), commonly content or sender reputation.',
    likelyCause: 'Poor sender reputation or content flagged as spam.',
    fix: 'Review content and authentication, then contact Apple postmaster support with the full response if it continues.',
    severity: 'critical',
  },
  {
    id: 'apple-hm08',
    match: /\[HM08\]/i,
    provider: 'apple',
    title: 'Apple rejected the message (HM08)',
    explanation: 'Apple returned HM08. We could not find a public definition, so treat it as a reputation or policy rejection (unverified).',
    likelyCause: 'Likely sender reputation or authentication.',
    fix: 'Check SPF, DKIM, DMARC and PTR, then contact Apple postmaster support with the log line.',
    severity: 'warn',
  },
  // ------------------------------------------------------------------ generic
  {
    id: 'dmarc-reject',
    match: /dmarc/i,
    title: 'Message failed DMARC',
    explanation: 'The receiver applied the From domain DMARC policy and the message failed alignment.',
    likelyCause: 'SPF and DKIM pass but do not align with the From domain, or one is missing.',
    fix: 'Verify the domain, publish the DKIM record, and align the return-path domain.',
    severity: 'critical',
  },
  {
    id: 'ptr-auth',
    match: /\b5\.7\.2[56]\b|reverse dns|ptr record|rdns/i,
    title: 'Reverse DNS or authentication check failed',
    explanation: 'The receiver wants a PTR record for the sending IP or an authenticated message.',
    likelyCause: 'Missing PTR, or SPF/DKIM failure.',
    fix: 'Set a PTR that matches the MTA hostname and confirm SPF and DKIM.',
    severity: 'critical',
  },
  {
    id: 'mailbox-full',
    match: /\b[45]\.2\.2\b|over quota|mailbox full/i,
    title: 'Recipient mailbox is full',
    explanation: 'The recipient mailbox cannot accept more mail right now.',
    likelyCause: 'An unattended or abandoned mailbox.',
    fix: 'Nothing to fix on the sender side. Retries continue; suppress the address if it keeps failing.',
    severity: 'info',
  },
  {
    id: 'no-user',
    match: /\b5\.1\.[01]\b|user unknown|no such user|does not exist|unknown user/i,
    title: 'Recipient address does not exist',
    explanation: 'The mailbox or domain does not exist. This is a permanent failure.',
    likelyCause: 'A typo, a closed account, or a stale or purchased list.',
    fix: 'Remove the address. A high rate of these hurts reputation, so validate addresses at signup.',
    severity: 'warn',
  },
  {
    id: 'dns-domain',
    match: /\b5\.1\.2\b|\b5\.4\.4\b|\b5\.4\.1\b|domain not found|no mx/i,
    title: 'Recipient domain or route problem',
    explanation: 'The recipient domain could not be found or does not accept mail (5.1.2, 5.4.4), or the recipient refused delivery for access reasons (5.4.1).',
    likelyCause: 'A mistyped domain, a domain without MX records, or recipient-side access control.',
    fix: 'Remove or correct the address.',
    severity: 'warn',
  },
  {
    id: 'greylist',
    match: /\b4\.2\.1\b|greylist|graylist|try again later/i,
    title: 'Temporary deferral (possible greylisting)',
    explanation: 'The receiving server asked the sender to retry. Greylisting is a common cause.',
    likelyCause: 'A greylisting filter or a busy mailbox. It usually clears on retry.',
    fix: 'No action. Retries will deliver. Escalate only if the same domain keeps deferring for a day.',
    severity: 'info',
  },
  {
    id: 'generic-policy',
    match: /\b5\.7\.\d+\b/,
    title: 'Rejected by receiver policy',
    explanation: 'A 5.7.x code is a security or policy rejection. The response text names the exact reason.',
    likelyCause: 'Reputation, a blocklist, authentication, or content.',
    fix: 'Read the response text, check blocklists and authentication.',
    severity: 'warn',
  },
];

function toKey(code: string | null | undefined, response: string | null | undefined): string {
  return `${code ?? ''} ${response ?? ''}`.trim();
}

/**
 * Explain a bounce. `code` is an enhanced status (5.7.1) or an SMTP code (550) or both. If a
 * provider is given, entries for a different provider are skipped.
 */
export function explain(
  code: string | null | undefined,
  response: string | null | undefined,
  provider?: ProviderGroupKey | null,
): AdminBounceExplanation | null {
  const text = toKey(code, response);
  if (!text) return null;
  for (const e of KNOWLEDGE_BASE) {
    if (e.provider && provider && e.provider !== provider) continue;
    if (!e.match.test(text)) continue;
    return {
      code: (code ?? '').trim() || e.id,
      provider: e.provider ?? provider ?? null,
      title: e.title,
      explanation: e.explanation,
      likelyCause: e.likelyCause,
      fix: e.fix,
      severity: e.severity,
    };
  }
  return null;
}

export class BounceExplainerService {
  public static explain = explain;
}
