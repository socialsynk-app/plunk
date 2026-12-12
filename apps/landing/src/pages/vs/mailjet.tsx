import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'mailjet',
  name: 'Mailjet',
  seo: {
    title: `Open-Source Mailjet Alternative with Automation | ${BRAND}`,
    description: `Mailjet keeps automation to its Premium plan. ${BRAND} is open source and pay-as-you-go at $0.25 per 1,000 emails, with automation on every account.`,
    ogTitle: `Open-Source Mailjet Alternative with Automation | ${BRAND}`,
    ogDescription: `Mailjet keeps automation to its Premium plan. ${BRAND} is pay-as-you-go, and open-source, with automation on every account.`,
    ogImageTitle: 'Open-Source Mailjet Alternative',
  },
  headline: (
    <>
      The Mailjet alternative
      <br />
      with automation on every plan
    </>
  ),
  summary: `Mailjet covers transactional and marketing email on monthly plans, with automation only on Premium. ${BRAND} includes multi-step workflows on every account, bills $0.25 per 1,000 emails, and is open source.`,
  differences: [
    {
      kind: 'workflows',
      title: 'Automation Mailjet does not have',
      copy: 'Build onboarding, drip and re-engagement sequences with triggers, delays and conditions. Mailjet includes automation only on its Premium plan.',
    },
    {
      kind: 'pricing',
      title: 'No capacity you do not use',
      copy: `${BRAND} bills $0.25 per 1,000 emails sent. Mailjet sells monthly tiers, from $9 a month for 8,000 emails or $19 for 15,000, whether you send them or not.`,
    },
    {
      kind: 'ownership',
      title: 'Open source, and yours to host',
      copy: `${BRAND} is AGPL-3.0 licensed, so you can read every line of the code. Mailjet is closed source.`,
    },
  ],
  chooseEmailmile: [
    'You want onboarding and drip sequences that run on their own',
    'Your sending volume changes and you do not want a monthly tier',
    'You want open-source code you can read and audit',
  ],
  chooseThem: [
    'You test campaigns with inbox previews or built-in A/B testing',
    'A larger free tier of 200 emails a day matters to you',
    'You want a long-running platform with a broad feature set',
  ],
  table: [
    {feature: 'Free tier', plunk: '3,000 emails/month', competitor: '200 emails/day (6,000/month)'},
    {feature: 'Pricing model', plunk: 'Pay-as-you-go', competitor: 'Monthly subscription plans'},
    {feature: 'Open source', plunk: true, competitor: false},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Marketing campaigns', plunk: true, competitor: true},
    {feature: 'Workflow automation', plunk: true, competitor: 'Premium plan only'},
    {feature: 'Dynamic segmentation', plunk: true, competitor: 'Essential plan and up'},
    {feature: 'Event tracking', plunk: true, competitor: true},
    {feature: 'Custom domains', plunk: true, competitor: true},
  ],
  faqs: [
    {
      question: `When should I choose Mailjet over ${BRAND}?`,
      answer: `Choose Mailjet if you need inbox preview testing or built-in A/B testing for email campaigns. Mailjet has been around longer and has a broad feature set. Choose ${BRAND} if you want automation without upgrading, want an open-source platform, or prefer pay-as-you-go pricing without monthly subscription commitments.`,
    },
    {
      question: `What is the pricing difference between ${BRAND} and Mailjet?`,
      answer: `${BRAND} is pure pay-as-you-go at $0.25 per 1,000 emails — you pay only for what you send. Mailjet uses monthly subscription tiers: plans start at $9/month for 8,000 emails, and the Essential plan is $19/month for 15,000. For variable sending volumes, ${BRAND} is more cost-effective since you never pay for capacity you don't use.`,
    },
    {
      question: `Is migration from Mailjet to ${BRAND} complex?`,
      answer: `Migration requires updating your API integration since ${BRAND} and Mailjet use different API structures. Core concepts (templates, webhooks, custom domains) map directly. Most teams complete the technical migration in a few hours. Contact lists and templates can be adapted with minimal effort.`,
    },
    {
      question: `What does ${BRAND} offer that Mailjet doesn't?`,
      answer: `${BRAND} adds multi-step workflow automation (triggers, delays, conditions — perfect for onboarding and drip sequences) and is fully open-source under AGPL-3.0, so you can read every line of the code. Mailjet includes automation only on Premium. ${BRAND} also uses pure pay-as-you-go pricing rather than tiered subscriptions.`,
    },
  ],
  cta: {title: 'Automation on every account, no monthly plan.'},
};

export default function MailjetComparison() {
  return <ComparisonPage comparison={comparison} />;
}
