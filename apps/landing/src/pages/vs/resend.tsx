import React from 'react';

import {ComparisonPage} from '../../components';
import type {Comparison} from '../../components';
import {BRAND} from '../../lib/brand';

const comparison: Comparison = {
  slug: 'resend',
  name: 'Resend',
  seo: {
    title: `Open-Source Resend Alternative at $0.25 per 1,000 Emails | ${BRAND}`,
    description: `Resend bills transactional email by plan and marketing by contact. ${BRAND} charges $0.25 per 1,000 emails for both, with unlimited contacts. Open source, with unlimited contacts.`,
    ogTitle: `Open-Source Resend Alternative at $0.25 per 1,000 Emails | ${BRAND}`,
    ogDescription: `Resend bills transactional email by plan and marketing by contact. ${BRAND} charges $0.25 per 1,000 emails for both, with unlimited contacts.`,
    ogImageTitle: 'Open-Source Resend Alternative',
  },
  headline: (
    <>
      The Resend alternative
      <br />
      with one simple bill
    </>
  ),
  summary: `Resend sells transactional email and marketing email as separate plans, with marketing priced per contact. ${BRAND} sends both, plus workflows, at $0.25 per 1,000 emails with unlimited contacts, and it is open source.`,
  differences: [
    {
      kind: 'pricing',
      title: 'Never priced per contact',
      copy: `Resend marketing plans are sized by how many contacts you store. ${BRAND} stores unlimited contacts for free and bills only for the emails you send.`,
    },
    {
      kind: 'campaigns',
      title: 'One plan for everything',
      copy: 'Transactional, campaign and workflow email share one price and one contact list. No second plan to size, no second limit to watch.',
    },
    {
      kind: 'ownership',
      title: 'Open source',
      copy: `${BRAND} is AGPL-3.0 licensed, so you can read every line of the code. Resend’s platform is closed source.`,
    },
  ],
  chooseEmailmile: [
    'You have a large contact list and send to it occasionally',
    'You want one price for transactional, marketing and automated email',
    'You want open-source code you can read and audit',
  ],
  chooseThem: [
    'You build emails with React Email and want the tightest integration',
    'You prefer a fixed monthly plan to pay-as-you-go',
  ],
  table: [
    {feature: 'Free tier', plunk: '3,000 emails/month', competitor: '3,000 emails/month'},
    {feature: 'Transactional pricing', plunk: '$0.25 per 1,000 emails', competitor: 'Monthly plans from $20'},
    {feature: 'Marketing pricing', plunk: '$0.25 per 1,000 emails', competitor: 'Per contact, from $40/month'},
    {feature: 'Unlimited contacts', plunk: true, competitor: false},
    {feature: 'Open source', plunk: true, competitor: false},
    {feature: 'Transactional emails', plunk: true, competitor: true},
    {feature: 'Broadcasts and campaigns', plunk: true, competitor: true},
    {feature: 'Automations', plunk: true, competitor: true},
    {feature: 'Segments', plunk: true, competitor: true},
    {feature: 'Inbound email', plunk: true, competitor: true},
  ],
  faqs: [
    {
      question: `When should I choose Resend over ${BRAND}?`,
      answer: `Choose Resend if your team builds emails with React Email and wants the tightest integration, or prefers a fixed monthly plan. Choose ${BRAND} if you also send to a large contact list, since ${BRAND} never prices by contacts, or if you want an open-source platform.`,
    },
    {
      question: `What is the pricing difference between ${BRAND} and Resend?`,
      answer: `Resend has separate plans: transactional email by monthly volume, and marketing email by the number of contacts you store. ${BRAND} charges $0.25 per 1,000 emails, whatever kind, with unlimited contacts and no monthly plan. Pricing checked against resend.com in October 2026.`,
    },
    {
      question: 'Is Resend open source?',
      answer: `No. Resend’s platform is closed source and only available as a hosted service; React Email, the template library Resend maintains, is the open-source part. ${BRAND} is open source under AGPL-3.0, so you can read exactly how your email is handled.`,
    },
    {
      question: `Is migration from Resend to ${BRAND} complex?`,
      answer: `You verify your domain in ${BRAND}, change your send calls to ${BRAND}’s endpoint, and import your contacts from a CSV. Both use a recipient, subject and HTML body or a template, so the concepts carry over. Most teams finish in an afternoon.`,
    },
    {
      question: `Does ${BRAND} have the same features as Resend?`,
      answer: `Both have transactional email, broadcasts, automations, segments, webhooks and inbound email. The differences are pricing, where ${BRAND} bills per email and never per contact, and ownership, since ${BRAND} is open source.`,
    },
  ],
  cta: {title: 'One price for every email you send.'},
};

export default function ResendComparison() {
  return <ComparisonPage comparison={comparison} />;
}
