import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

/**
 * useSend is the other open-source platform people find next to Emailmile. Both
 * are AGPL open source, so the page leads with what differs: automation,
 * segments and price. Their pricing was checked against usesend.com in
 * October 2026.
 */
const comparison: Comparison = {
  slug: 'usesend',
  name: 'useSend',
  seo: {
    title: `${BRAND} vs useSend: Open-Source Email Platforms Compared`,
    description: `${BRAND} and useSend are both open source. ${BRAND} adds workflow automation, dynamic segments and a lower price per email.`,
    ogTitle: `${BRAND} vs useSend: Open-Source Email Platforms Compared`,
    ogDescription: `Both are open source. ${BRAND} adds workflow automation, dynamic segments and a lower price per email.`,
    ogImageTitle: `${BRAND} vs useSend`,
  },
  headline: (
    <>
      The useSend alternative
      <br />
      with automation
    </>
  ),
  summary: `${BRAND} and useSend are both open source. ${BRAND} adds event-triggered workflows and segments that update themselves, and charges $0.25 per 1,000 for every email.`,
  differences: [
    {
      kind: 'workflows',
      title: 'Workflows, not just sends',
      copy: 'Onboarding, trial and win-back sequences with triggers, delays and conditions, started by the events your product already tracks.',
    },
    {
      kind: 'segments',
      title: 'Segments that keep up',
      copy: 'Audiences built from contact data and email activity that update as contacts change, ready for campaigns and workflow triggers.',
    },
    {
      kind: 'pricing',
      title: 'One lower price for every email',
      copy: `${BRAND} charges $0.25 per 1,000 emails, transactional or marketing, with no monthly minimum. useSend charges $0.40 and $1 per 1,000.`,
    },
  ],
  chooseEmailmile: [
    'You want automated sequences triggered by product events',
    'You want segments that update themselves for campaigns and workflows',
    'You send marketing email and want it at the transactional price',
  ],
  chooseThem: [
    'You already run useSend and only need transactional and broadcast email',
    'You want typed SDKs for TypeScript, Python, Go or PHP',
  ],
  table: [
    {feature: 'Free tier', plunk: '3,000 emails/month', competitor: '3,000 emails/month'},
    {
      feature: 'Paid pricing',
      plunk: '$0.25 per 1,000 emails',
      competitor: '$0.40 per 1,000 transactional, $1 per 1,000 marketing',
    },
    {feature: 'Monthly minimum', plunk: 'None', competitor: '$10'},
    {feature: 'Open source', plunk: 'AGPL-3.0', competitor: 'AGPL-3.0'},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: true},
    {feature: 'SMTP', plunk: true, competitor: true},
    {feature: 'Workflow automation', plunk: true, competitor: false},
    {feature: 'Dynamic segments', plunk: true, competitor: false},
  ],
  faqs: [
    {
      question: `What is the difference between ${BRAND} and useSend?`,
      answer: `Both are open-source email platforms with transactional email, campaigns and SMTP. ${BRAND} adds workflow automation triggered by events and dynamic segments. Both free tiers cover 3,000 emails a month; ${BRAND}’s paid price is lower for transactional and marketing email alike.`,
    },
    {
      question: 'Which one is cheaper?',
      answer: `${BRAND}, for most senders. useSend charges $0.40 per 1,000 transactional emails and $1 per 1,000 marketing emails, with a $10 monthly minimum on its paid plan. ${BRAND} charges $0.25 per 1,000 for every email, with no minimum. Both free tiers cover 3,000 emails a month.`,
    },
    {
      question: `How hard is it to switch from useSend to ${BRAND}?`,
      answer: `Your domains need verifying again, and your send calls change to ${BRAND}’s endpoint, which takes a recipient, a subject and a body or a template ID. Apps that send over SMTP only need new credentials. Contacts can be imported from a CSV.`,
    },
  ],
  cta: {title: 'Open source email, with automation included.'},
};

export default function UseSendComparison() {
  return <ComparisonPage comparison={comparison} />;
}
