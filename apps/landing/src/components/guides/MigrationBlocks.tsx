import Link from 'next/link';
import React from 'react';

import {GuideCode, GuideSection, GuideSteps, GuideTable} from './GuideBlocks';
import {InfoBox} from './InfoBox';

/**
 * The parts every migration guide shares. They describe Emailmile, so they are
 * written once: if the import rules or the DNS records change, one file
 * changes. Every claim here is checked against the code it describes
 * (apps/api/src/jobs/import-processor.ts, apps/web DomainsSettings,
 * apps/smtp, apps/api Webhooks controller).
 */

export const EMAILMILE_ENDPOINT = 'https://emailmile.com/v1/send';

/** The Emailmile side of a send, shared by the "after" code samples. */
export function plunkSend(body: string, comment = ''): string {
  return `${comment}const response = await fetch('${EMAILMILE_ENDPOINT}', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: \`Bearer \${process.env.EMAILMILE_SECRET_KEY}\`,
  },
  body: JSON.stringify(${body}),
});

if (!response.ok) {
  throw new Error(\`Emailmile returned \${response.status}\`);
}`;
}

/** Adding the domain in Emailmile while the old provider keeps sending. */
export function DomainSection({provider, theirRecords}: {provider: string; theirRecords: string}) {
  return (
    <GuideSection id={'domain'} title={'1. Verify your domain in Emailmile'}>
      <p>
        Add your sending domain under <strong>Settings → Domains</strong> in Emailmile. Emailmile shows three CNAME records
        named <code>&lt;token&gt;._domainkey</code>, pointing to <code>&lt;token&gt;.dkim.amazonses.com</code>. Add
        them at your DNS provider and Emailmile marks the domain verified once they resolve.
      </p>
      <p>
        You do not need to remove anything first. {theirRecords} Emailmile’s DKIM selectors are different, so both sets of
        records can live side by side and {provider} keeps working while you move.
      </p>
      <p>
        Emailmile also offers an optional custom MAIL FROM domain: an MX and an SPF TXT record on a <code>plunk.</code>{' '}
        subdomain. It aligns bounces with your domain and is worth adding, but sending works without it.
      </p>
      <InfoBox title={'Check the records before you switch'}>
        Use the <Link href={'/tools/dkim-checker'}>DKIM checker</Link> to confirm the new records are public. DNS
        changes can take a while to spread, so do this step first and the rest while you wait.
      </InfoBox>
    </GuideSection>
  );
}

/** What the importer actually does with a CSV, from import-processor.ts. */
export function ImportRules() {
  return (
    <GuideTable
      head={['Column', 'What Emailmile does with it']}
      rows={[
        [<code key={'e'}>email</code>, 'Required. Rows without a valid address are skipped and listed as errors.'],
        [
          <code key={'s'}>subscribed</code>,
          'Optional. true, 1 or yes subscribes the contact; any other value unsubscribes it. Empty keeps an existing contact as it is; new contacts default to subscribed.',
        ],
        [
          'Anything else',
          'Stored as a custom field. Headers are lowercased, so firstName becomes firstname and First Name becomes first name.',
        ],
      ]}
    />
  );
}

/** Webhooks are workflows with a webhook step, not a global endpoint setting. */
export function WebhooksSection({
  id,
  title,
  provider,
  mapping,
}: {
  id: string;
  title: string;
  provider: string;
  mapping: [string, string][];
}) {
  return (
    <GuideSection id={id} title={title}>
      <p>
        Emailmile has no global webhook setting. Instead, you create a workflow that starts on an event and add a{' '}
        <strong>Webhook</strong> step that posts to your URL. One workflow per event you care about, each with its own
        URL and headers if you want them.
      </p>
      <GuideTable
        mono
        head={[`${provider} event`, 'Emailmile event']}
        rows={mapping.map(([theirs, ours]) => [theirs, ours])}
      />
      <p>
        Emailmile’s <code>email.open</code> and <code>email.click</code> fire on the first open and first click of each
        email, not on every one. The payloads differ, so the code that reads them needs updating. Emailmile’s payload for each event is listed in the{' '}
        <a href={'https://emailmile.com/webhooks'}>webhooks guide</a>.
      </p>
    </GuideSection>
  );
}

/** Running both, then switching. */
export function CutoverSection({provider, id = 'switch', title}: {provider: string; id?: string; title: string}) {
  return (
    <GuideSection id={id} title={title}>
      <GuideSteps
        steps={[
          {
            title: 'Send to yourself first',
            body: 'Send a few real templates from Emailmile to your own inboxes and check rendering, links and variables. Gmail’s “Show original” should report DKIM pass for your domain.',
          },
          {
            title: 'Move one kind of email at a time',
            body: `Switch one flow, such as password resets, and watch delivery in Emailmile for a day before moving the rest. ${provider} stays available as a fallback the whole time.`,
          },
          {
            title: 'Remove the old records last',
            body: `Once nothing sends through ${provider} any more, wait a few days for any retries to settle, then remove its DNS records and cancel the plan.`,
          },
        ]}
      />
    </GuideSection>
  );
}

/** The SMTP alternative for apps that already send over SMTP. */
export function SmtpSwap({provider, theirs}: {provider: string; theirs: string}) {
  return (
    <>
      <p>
        If your app sends through {provider}’s SMTP server instead of the API, only the settings change:
      </p>
      <GuideCode
        title={'SMTP settings'}
        code={`# Before (${provider})
${theirs}

# After (Emailmile)
host:     smtp.emailmile.com
port:     587 (STARTTLS) or 465 (TLS)
username: emailmile
password: an Emailmile secret key (sk_emailmile_...)`}
      />
    </>
  );
}
