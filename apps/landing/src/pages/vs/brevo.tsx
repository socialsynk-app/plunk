import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'brevo',
  name: 'Brevo',
  seo: {
    title: `Brevo (Sendinblue) Alternative, Open Source | ${BRAND}`,
    description: `Done with Brevo's monthly plans? ${BRAND} is a developer-first, open-source alternative that bills $0.25 per 1,000 emails with no tier to commit to.`,
    ogTitle: `Brevo (Sendinblue) Alternative, Open Source | ${BRAND}`,
    ogDescription: `Done with Brevo's monthly plans? ${BRAND} is open-source and bills $0.25 per 1,000 emails with no tier to commit to.`,
    ogImageTitle: 'Brevo Alternative: Developer-First & Open Source',
  },
  headline: (
    <>
      The Brevo alternative
      <br />
      built for developers
    </>
  ),
  summary: `Brevo is an all-in-one marketing suite with SMS, chat and CRM, priced in monthly tiers by email volume. ${BRAND} focuses on email for products, stores unlimited contacts and charges $0.25 per 1,000 emails sent, with no tier to pick.`,
  differences: [
    {
      kind: 'pricing',
      title: 'No tier to commit to',
      copy: `${BRAND} charges $0.25 per 1,000 emails you send, with no monthly plan. Brevo sells monthly volume tiers that you pick in advance.`,
    },
    {
      kind: 'workflows',
      title: 'Automation on every plan',
      copy: 'Workflows are included for everyone. On Brevo, full automation starts on the Standard plan.',
    },
    {
      kind: 'ownership',
      title: 'Open source',
      copy: `${BRAND} is AGPL-3.0 licensed, so you can read every line of the code. Brevo is proprietary.`,
    },
  ],
  chooseEmailmile: [
    'Your sending volume changes from month to month',
    'You want full automation without upgrading your plan',
    'You want open-source code you can read and audit',
  ],
  chooseThem: [
    'You want SMS, chat and CRM alongside email',
    'You prefer an all-in-one marketing suite over a focused tool',
    'You want one vendor for all your marketing channels',
  ],
  table: [
    {feature: 'Pricing model', plunk: 'Pay-as-you-go per email', competitor: 'Monthly tiers by email volume'},
    {feature: 'Open source', plunk: true, competitor: false},
    {feature: 'Target audience', plunk: 'Developers & SaaS', competitor: 'All-in-one marketing suite'},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: true},
    {feature: 'Workflow automation', plunk: 'Included', competitor: 'Standard plan and up'},
  ],
  faqs: [
    {
      question: `What is the difference between ${BRAND} and Brevo (Sendinblue)?`,
      answer: `${BRAND} is built for developers with a simple API and pay-as-you-go pricing, while Brevo is an all-in-one marketing suite with more features but higher complexity. ${BRAND} is open-source, while Brevo is proprietary. ${BRAND} charges per email sent with unlimited contacts, while Brevo uses monthly plans based on email volume.`,
    },
    {
      question: `Is ${BRAND} cheaper than Brevo?`,
      answer: `It depends on your usage pattern. ${BRAND}'s pay-as-you-go model ($0.25 per 1,000 emails) with unlimited contacts is often more cost-effective for businesses with large contact lists but moderate email volume. Brevo sells monthly plans sized by email volume, so you pay for the tier you picked whether or not you use it.`,
    },
    {
      question: `Is ${BRAND} easier to use than Brevo?`,
      answer: `For developers, yes. ${BRAND} focuses on email essentials with a clean API and minimal setup. Brevo offers more features (SMS, chat, CRM) which adds complexity. If you just need email automation, ${BRAND} is simpler. If you need an all-in-one marketing platform, Brevo might be better.`,
    },
    {
      question: `How easy is it to migrate from Brevo to ${BRAND}?`,
      answer: `Migration is straightforward. Export your contacts from Brevo, import them to ${BRAND} via CSV, and update your application to use ${BRAND}'s API. Most migrations take less than a day. ${BRAND}'s API is well-documented and easy to integrate.`,
    },
  ],
  cta: {title: 'Pay for the emails you send, not a tier.'},
};

export default function BrevoComparison() {
  return <ComparisonPage comparison={comparison} />;
}
