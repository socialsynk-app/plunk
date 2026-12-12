import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'postmark',
  name: 'Postmark',
  seo: {
    title: `Postmark Alternative: Pay-As-You-Go vs Fixed Pricing | ${BRAND}`,
    description: `Postmark starts at $15/month for 10k emails. ${BRAND} charges $0.25 per 1,000 emails — no subscription, no minimums. Plus marketing campaigns, workflows, and open-source code.`,
    ogTitle: `Postmark Alternative: Pay-As-You-Go vs Fixed Pricing | ${BRAND}`,
    ogDescription: `Postmark starts at $15/month for 10k emails. ${BRAND} charges $0.25 per 1,000 emails — no subscription, no minimums. Plus marketing campaigns and open-source code.`,
    ogImageTitle: 'Postmark Alternative: Pay-As-You-Go vs Fixed Pricing',
  },
  headline: (
    <>
      The Postmark alternative
      <br />
      with marketing included
    </>
  ),
  summary: `Postmark is built for transactional email, with broadcasts sent through a separate stream but no campaign builder. ${BRAND} sends transactional email from its own mail servers and adds campaigns, workflows and segments on the same account, at $0.25 per 1,000 emails.`,
  differences: [
    {
      kind: 'campaigns',
      title: 'Newsletters from the same account',
      copy: 'Build, schedule and track newsletters in the dashboard. Postmark sends broadcasts through its API, without a campaign builder or audiences.',
    },
    {
      kind: 'pricing',
      title: 'No monthly minimum',
      copy: `Postmark’s paid plans start at $15 a month for 10,000 emails. ${BRAND} charges $0.25 per 1,000 emails, with transactional and marketing at the same rate.`,
    },
    {
      kind: 'transactional',
      title: 'Transactional stays reliable',
      copy: 'Transactional email goes out on its own IPs, apart from marketing, with custom domains, DKIM and delivery analytics. Use it for transactional email only if that is all you need.',
    },
  ],
  chooseEmailmile: [
    'You want transactional and marketing email on one bill',
    'You want automated sequences like onboarding or re-engagement',
    'You want open-source code you can read and audit',
  ],
  chooseThem: [
    'You only send transactional email and want a service focused on it',
    'You already have a separate tool for newsletters and automation',
    'You prefer a fixed monthly plan to paying per email',
  ],
  table: [
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: 'Broadcast streams (API)'},
    {feature: 'Workflow automation', plunk: true, competitor: false},
    {feature: 'Dynamic segmentation', plunk: true, competitor: false},
    {feature: 'Open source', plunk: true, competitor: false},
  ],
  faqs: [
    {
      question: `What is the main difference between ${BRAND} and Postmark?`,
      answer: `Postmark focuses on transactional email, with broadcasts sent through the API, while ${BRAND} offers transactional emails plus marketing campaigns, workflow automation, and dynamic segmentation. ${BRAND} is also open-source, giving you more flexibility and control.`,
    },
    {
      question: `Is ${BRAND} as reliable as Postmark for transactional emails?`,
      answer: `Yes. ${BRAND} sends from its own dedicated mail servers, and transactional email uses IPs kept apart from marketing, as Postmark does with its streams. Both support custom domains, DKIM authentication, and provide detailed delivery analytics. The key difference is ${BRAND} adds marketing and automation features on top.`,
    },
    {
      question: `Can I use ${BRAND} for just transactional emails like Postmark?`,
      answer: `Absolutely. You can use ${BRAND} purely for transactional emails just like Postmark. The marketing campaigns and workflows are optional features that are available when you need them, at no extra cost.`,
    },
    {
      question: `Why should I choose ${BRAND} over Postmark?`,
      answer: `Choose ${BRAND} if you want transactional emails plus marketing capabilities in one platform. You get campaigns, automation, and segmentation without paying for a second service. ${BRAND} is also open-source, so you can inspect the code.`,
    },
    {
      question: `How easy is it to migrate from Postmark to ${BRAND}?`,
      answer: `Migration is straightforward. ${BRAND}'s API is simple and well-documented. Update your application to use ${BRAND}'s API endpoints, configure your custom domain, and you're ready to go. Most migrations take a few hours.`,
    },
  ],
  cta: {title: 'Keep your transactional email and add marketing to it.'},
};

export default function PostmarkComparison() {
  return <ComparisonPage comparison={comparison} />;
}
