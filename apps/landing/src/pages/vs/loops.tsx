import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'loops',
  name: 'Loops',
  seo: {
    title: `Loops Alternative: Open Source & No Contact Limits | ${BRAND}`,
    description: `Need more control than Loops offers? ${BRAND} is open-source with pay-as-you-go pricing, no contact limits, and full code transparency.`,
    ogTitle: `Loops Alternative: Open Source & No Contact Limits | ${BRAND}`,
    ogDescription: `Need more control than Loops offers? ${BRAND} is open-source with pay-as-you-go pricing and no contact limits.`,
    ogImageTitle: 'Loops Alternative: Open Source & No Contact Limits',
  },
  headline: (
    <>
      The Loops alternative
      <br />
      that is open source
    </>
  ),
  summary: `Loops is a proprietary email platform with a free tier and monthly plans capped by contacts. ${BRAND} covers the same ground (transactional email, campaigns, workflows, segments) but is open source, has no contact limits, and charges $0.25 per 1,000 emails.`,
  differences: [
    {
      kind: 'ownership',
      title: 'Open source',
      copy: `${BRAND} is AGPL-3.0 licensed, so you can read every line of the code. Loops is proprietary.`,
    },
    {
      kind: 'pricing',
      title: 'No contact limits',
      copy: `Loops prices its tiers by contact count. ${BRAND} stores unlimited contacts and charges $0.25 per 1,000 emails sent.`,
    },
    {
      kind: 'transactional',
      title: 'A free plan sized for real use',
      copy: `${BRAND}’s free plan covers 3,000 emails a month with no daily cap, transactional and marketing alike.`,
    },
  ],
  chooseEmailmile: [
    'You want to read the code that sends your email',
    'You want open-source code you can read and audit',
    'You have a large or fast-growing contact list',
  ],
  chooseThem: [
    'You prefer a fixed monthly subscription',
    'Your contact list fits comfortably within a tier',
    'Your team wants a tool built only for SaaS marketing',
  ],
  table: [
    {feature: 'Pricing model', plunk: 'Pay-as-you-go', competitor: 'Monthly subscription tiers'},
    {feature: 'Open source', plunk: true, competitor: false},
    {feature: 'Contact limits', plunk: 'Unlimited', competitor: 'Tier-based limits'},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: true},
    {feature: 'Workflow automation', plunk: true, competitor: true},
    {feature: 'Dynamic segmentation', plunk: true, competitor: true},
    {feature: 'API access', plunk: true, competitor: true},
  ],
  faqs: [
    {
      question: `What is the main difference between ${BRAND} and Loops?`,
      answer: `${BRAND} is open-source (AGPL-3.0), while Loops is a proprietary SaaS platform. ${BRAND} uses pay-as-you-go pricing with no contact limits, whereas Loops uses subscription tiers with contact-based limits. Both offer similar features, but ${BRAND} gives you full transparency and control.`,
    },
    {
      question: `Is ${BRAND} cheaper than Loops?`,
      answer: `It depends on your usage. ${BRAND}'s pay-as-you-go model ($0.25 per 1,000 emails) means you only pay for what you send. Loops charges monthly subscriptions based on contact count. For businesses with variable email volume or growing contact lists, ${BRAND} is often more cost-effective.`,
    },
    {
      question: `Does ${BRAND} have the same modern features as Loops?`,
      answer: `Yes. ${BRAND} offers transactional emails, marketing campaigns, workflow automation, dynamic segmentation, and a modern API, just like Loops. The key difference is ${BRAND} is open-source, and has no contact limits.`,
    },
    {
      question: `How easy is it to migrate from Loops to ${BRAND}?`,
      answer: `Migration is straightforward. Export your contacts from Loops, import them to ${BRAND} via CSV, and update your application to use ${BRAND}'s API. Most migrations can be completed in a few hours.`,
    },
  ],
  cta: {title: 'Keep the features, drop the contact limits.'},
};

export default function LoopsComparison() {
  return <ComparisonPage comparison={comparison} />;
}
