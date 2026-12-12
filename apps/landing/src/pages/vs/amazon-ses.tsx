import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'amazon-ses',
  name: 'Amazon SES',
  seo: {
    title: `${BRAND} vs Amazon SES: Full Email Platform vs Raw Delivery | ${BRAND}`,
    description: `Amazon SES handles delivery, with no campaigns, editor or per-email log. ${BRAND} is the full open-source email platform, with automation included, and can send through your own SES account.`,
    ogTitle: `${BRAND} vs Amazon SES: Full Email Platform vs Raw Delivery | ${BRAND}`,
    ogDescription: `SES is raw email delivery. ${BRAND} is the full platform — contact management, campaigns, automation, and analytics. Open-source.`,
    ogImageTitle: `${BRAND} vs Amazon SES`,
  },
  headline: (
    <>
      The Amazon SES alternative
      <br />
      that is a full platform
    </>
  ),
  summary: `Amazon SES delivers email and nothing else. ${BRAND} adds contacts, campaigns, workflows, bounce handling and a dashboard, so you do not have to build them yourself.`,
  differences: [
    {
      kind: 'campaigns',
      title: 'Contacts and campaigns included',
      copy: 'Store your subscribers, send broadcasts and track opens and clicks. SES has basic contact lists for unsubscribes, but no campaigns.',
    },
    {
      kind: 'workflows',
      title: 'Automation you do not have to build',
      copy: 'Run onboarding flows and drip sequences triggered by events. With raw SES you would write all of this yourself.',
    },
    {
      kind: 'ownership',
      title: 'Dedicated IPs at volume',
      copy: `High-volume senders can get dedicated IPs, warmed up for them, with a named deliverability manager.`,
    },
  ],
  chooseEmailmile: [
    'You want contacts, campaigns and automation without building them',
    'You want bounces, complaints and unsubscribes handled for you',
    'You want delivery, contacts and campaigns managed for you',
  ],
  chooseThem: [
    'You already have an email platform and only need delivery',
    'Your team wants to own every layer and has time to build it',
    'You want the lowest price per email, at $0.10 per 1,000',
  ],
  table: [
    {feature: 'Free tier', plunk: '3,000 emails/month', competitor: 'AWS Free Tier credits only'},
    {feature: 'Pricing model', plunk: 'Pay-as-you-go', competitor: 'Pay-as-you-go (delivery only)'},
    {feature: 'Open source', plunk: true, competitor: false},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: false},
    {feature: 'Workflow automation', plunk: true, competitor: false},
    {feature: 'Dynamic segmentation', plunk: true, competitor: false},
    {feature: 'Contact management', plunk: true, competitor: 'Basic contact lists'},
    {feature: 'Dashboard & analytics', plunk: true, competitor: 'Deliverability metrics only'},
  ],
  faqs: [
    {
      question: `When should I use raw Amazon SES instead of ${BRAND}?`,
      answer: `Use raw SES if you have an existing email platform and only need a delivery layer, or if your engineering team wants full control over every part of the stack and has the capacity to build contact management, unsubscribe handling, bounce processing, and analytics themselves.`,
    },
    {
      question: `Is ${BRAND} more expensive than Amazon SES?`,
      answer: `SES charges $0.10 per 1,000 emails ($0.0001/email) on à la carte pricing, or $0.16 per 1,000 on the Essentials plan new accounts start on, for delivery alone. ${BRAND}'s managed service has a free plan of 3,000 emails a month, then $0.25 per 1,000 emails ($0.00025/email) — 2.5x SES à la carte, but that includes contact management, campaigns, automation, segmentation, bounce/complaint handling, an admin dashboard, and unsubscribe management.`,
    },
    {
      question: `Does ${BRAND} use Amazon SES under the hood?`,
      answer: `${BRAND} Cloud sends from its own dedicated mail servers, not SES. It warms up its IPs gradually and keeps transactional mail separate from marketing mail.`,
    },
    {
      question: `How hard is it to migrate from SES to ${BRAND}?`,
      answer: `If you're currently sending through SES directly, migrating to ${BRAND} means switching your sending code to use ${BRAND}'s API instead of the SES SDK. You verify your domain again in the dashboard. The benefit: you immediately gain contact management, bounce handling, unsubscribe lists, campaign tools, and a dashboard — without building any of that yourself.`,
    },
  ],
  cta: {title: 'Send through SES without building the platform yourself.'},
};

export default function AmazonSesComparison() {
  return <ComparisonPage comparison={comparison} />;
}
