import {NextSeo} from 'next-seo';
import React from 'react';
import {
  CostCalculator,
  FAQSection,
  FeatureCTA,
  Footer,
  Navbar,
  PRICE_ROWS,
  PriceComparison,
  SectionHeader,
} from '../components';
import type {FAQ} from '../components';
import {motion} from 'framer-motion';
import {BRAND, SALES_EMAIL} from '../lib/brand';
import {DASHBOARD_URI} from '../lib/constants';
import {X, Check, Server} from 'lucide-react';

/**
 * Everything on every plan, grouped the way people shop for it, as short tick
 * lists. This was eleven full-width rows of title plus sentence, which took
 * a screen and a half to read and still left out half of what you get.
 */
const includedGroups: {title: string; items: string[]}[] = [
  {
    title: 'Sending',
    items: [
      'Transactional email',
      'Campaigns and newsletters',
      'SMTP relay',
      'Custom domains with DKIM',
      'Open and click tracking',
    ],
  },
  {
    title: 'Audience',
    items: ['Unlimited contacts', 'Dynamic segments', 'Email validation', 'Unsubscribe handling', 'Inbound email'],
  },
  {
    title: 'Automation',
    items: ['Event-triggered workflows', 'Delays and conditions', 'Webhook steps', 'Segment entry triggers'],
  },
  {
    title: 'Building',
    items: ['Visual and HTML editor', 'REST API', 'MCP server for agents', 'Open source'],
  },
];

/**
 * When a sender gets IPs of their own, and what keeps them. The numbers match
 * our IP warmup schedule: a new IP reaches
 * full volume in about four weeks, and an IP that goes quiet loses the
 * reputation it built, so a dedicated IP needs steady volume to stay useful.
 */
const dedicatedTerms: {value: string; label: string}[] = [
  {value: '300,000+', label: 'emails a month, for two months in a row, to qualify'},
  {value: '100,000', label: 'emails a month per IP, sent most days, to keep it warm'},
  {value: '4 weeks', label: 'of managed warmup before an IP carries your full volume'},
];

const dedicatedIncluded = [
  'Dedicated IPs, with transactional and marketing on separate IPs',
  'Warmup planned and run by us, with volume ramped day by day',
  'A named deliverability manager, a person who knows your account',
  'Priority support in a private Discord channel, replies within 4 business hours',
  'Onboarding and migration help: DNS, DMARC, lists and templates',
  'Monthly deliverability review: inbox placement, Gmail and Microsoft reputation',
  'Blocklist monitoring, with delisting handled for you',
  'Reverse DNS on your own domain, such as mail.yourcompany.com',
  'Volume pricing above 5 million emails a month',
];

/** The questions people ask before they pick a plan. Facts match the billing docs. */
const faqs: FAQ[] = [
  {
    question: 'What counts as an email?',
    answer:
      'Every recipient of a transactional send or a campaign, every workflow send, and every inbound email you receive counts as one. An email with attachments counts as two, whatever their size.',
  },
  {
    question: 'Is there a daily limit on the free plan?',
    answer:
      'No. The free plan is 3,000 emails a month with no daily cap, so you can send them in one go or spread them out. Sending stops at 3,000 until the next month or until you upgrade.',
  },
  {
    question: 'Are the first 3,000 emails free on the paid plan?',
    answer:
      'No. They are two separate plans. The paid plan bills every email at $0.25 per 1,000 from the first one and removes the Plunk branding.',
  },
  {
    question: 'Can I cap what I spend?',
    answer:
      'Yes. Set a monthly limit per category (transactional, campaigns, workflows, inbound) under Settings, Billing. You get a warning at 80% and sending in that category stops at the limit.',
  },
  {
    question: 'When does a dedicated IP make sense?',
    answer:
      'When you send at least 300,000 emails a month, every month. Below that, an IP of your own does not see enough mail to build a reputation, and our shared pools, which stay warm with mail from many senders, will deliver better. Transactional and marketing email are already on separate shared IPs on every plan.',
  },
  {
    question: 'What happens if my volume drops?',
    answer:
      'Each dedicated IP needs about 100,000 emails a month, sent most days, to stay warm. If you stay under that for two months, your deliverability manager will talk to you about moving back to the shared pools, so a cold IP never hurts your inbox placement.',
  },
  {
    question: 'Is there a minimum or a contract?',
    answer: 'No. There is no monthly fee and no commitment. You pay for the emails you sent, billed monthly.',
  },
];

export default function Pricing() {
  return (
    <>
      <NextSeo
        canonical="https://www.useplunk.com/pricing"
        title={'Plunk Pricing | The Open-Source Email Platform'}
        description={
          'Email pricing at $0.25 per 1,000 emails with unlimited contacts. The free plan includes 3,000 emails a month across transactional, workflow, and campaign email, with no daily cap.'
        }
        openGraph={{
          url: 'https://www.useplunk.com/pricing',
          title: 'Plunk Pricing | The Open-Source Email Platform',
          description:
            'Transparent email pricing at $0.25 per 1,000 emails with no contact limits. Free plan includes 3,000 emails/month. No hidden fees.',
          images: [
            {
              url: 'https://www.useplunk.com/api/og?title=Simple%2C+Honest+Pricing&description=%240.25+per+1%2C000+emails.+No+contact+limits.+Free+to+start.',
              width: 1200,
              height: 630,
              alt: 'Plunk Pricing',
            },
          ],
        }}
      />

      <Navbar />

      <main className={'text-neutral-800'}>
        {/* Hero */}
        <section className={'relative overflow-hidden'}>
          <div className={'mx-auto max-w-[88rem] px-6 pb-20 pt-20 sm:px-10 sm:pt-28 sm:pb-28'}>
            <div className={'hero-enter mx-auto max-w-4xl text-center'}>
              <h1
                className={
                  'font-display text-display font-extrabold leading-[0.92] tracking-[-0.04em] text-neutral-900'
                }
              >
                Simple, transparent pricing
              </h1>
              <p className={'mx-auto mt-6 max-w-2xl text-lead text-neutral-600'}>
                Free plan: 3,000 emails per month, no daily cap. Paid plan: $0.25 per 1,000 emails. Unlimited contacts,
                no hidden fees.
              </p>
            </div>
          </div>
        </section>

        {/* Pricing tiers */}
        <section className={'border-t border-neutral-200'}>
          <div className={'mx-auto max-w-[88rem] px-6 py-20 sm:px-10'}>
            <div className={'mx-auto grid max-w-4xl gap-px bg-neutral-200 sm:grid-cols-2'}>
              {/* Free */}
              <div className={'hero-enter flex flex-col bg-white p-10'} style={{animationDelay: '0.1s'}}>
                <p className={'text-label font-semibold text-neutral-500'}>Free forever</p>
                <div className={'mt-4 flex items-baseline gap-2'}>
                  <span className={'font-display text-6xl font-extrabold tracking-[-0.03em] text-neutral-900'}>
                    3,000
                  </span>
                  <span className={'text-lg text-neutral-500'}>emails / mo</span>
                </div>
                <p className={'mt-2 text-ui text-neutral-500'}>No credit card required. No daily cap</p>

                <ul className={'mt-8 flex-1 space-y-3'}>
                  {[
                    'Transactional emails',
                    'Workflow automation',
                    'Campaign broadcasts',
                    'Inbound email',
                    'Email validation',
                    'Custom domains',
                    'Click & open tracking',
                    'Unlimited contacts',
                  ].map(item => (
                    <li key={item} className={'flex items-center gap-3 text-ui text-neutral-600'}>
                      <Check className={'h-4 w-4 flex-shrink-0 text-neutral-900'} />
                      {item}
                    </li>
                  ))}
                  <li className={'flex items-center gap-3 text-ui text-neutral-500'}>
                    <X className={'h-4 w-4 flex-shrink-0'} />
                    Plunk branding on emails
                  </li>
                </ul>

                <motion.a
                  href={`${DASHBOARD_URI}/auth/signup`}
                  whileHover={{scale: 1.02}}
                  whileTap={{scale: 0.98}}
                  className={
                    'mt-10 block w-full rounded-full border border-neutral-300 px-6 py-3 text-center text-ui font-semibold text-neutral-900 transition hover:border-neutral-900'
                  }
                >
                  Start for free
                </motion.a>
              </div>

              {/* Pay as you grow */}
              <div
                className={'hero-enter flex flex-col bg-neutral-900 p-10 text-white'}
                style={{animationDelay: '0.2s'}}
              >
                <p className={'text-label font-semibold text-neutral-400'}>Pay as you grow</p>
                <div className={'mt-4 flex items-baseline gap-2'}>
                  <span className={'font-display text-6xl font-extrabold tracking-[-0.03em] text-white'}>$0.25</span>
                  <span className={'text-lg text-neutral-400'}>/ 1,000 emails</span>
                </div>
                <p className={'mt-2 text-ui text-neutral-400'}>No minimum. Billed monthly</p>

                <ul className={'mt-8 flex-1 space-y-3'}>
                  {[
                    'Everything in Free',
                    'No Plunk branding',
                    'Unlimited emails',
                    'Spend limits per category',
                    'No monthly fee or contract',
                  ].map(item => (
                    <li key={item} className={'flex items-center gap-3 text-ui text-neutral-300'}>
                      <Check className={'h-4 w-4 flex-shrink-0 text-white'} />
                      {item}
                    </li>
                  ))}
                </ul>

                <motion.a
                  href={`${DASHBOARD_URI}/auth/signup`}
                  whileHover={{scale: 1.02}}
                  whileTap={{scale: 0.98}}
                  className={
                    'mt-10 block w-full rounded-full bg-white px-6 py-3 text-center text-ui font-semibold text-neutral-900 transition hover:bg-neutral-100'
                  }
                >
                  Get started
                </motion.a>
              </div>
            </div>
          </div>
        </section>

        {/* What it costs */}
        <section>
          <div className={'mx-auto max-w-[88rem] px-6 pb-20 sm:px-10'}>
            <div className={'mx-auto grid max-w-5xl gap-12 lg:grid-cols-2 lg:items-center'}>
              <div>
                <SectionHeader
                  title={'What you will pay.'}
                  subtitle={'Pick your monthly volume. The price is the same per email at every volume.'}
                />
                <div className={'mt-10'}>
                  <CostCalculator />
                </div>
              </div>
              <div>
                <p className={'mb-6 text-ui text-neutral-500'}>For the same plan, others charge</p>
                <PriceComparison rows={PRICE_ROWS} note={'Based on plans matching Plunk at 10,000 emails per month.'} />
              </div>
            </div>
          </div>
        </section>

        {/* Every feature included */}
        <section>
          <div className={'mx-auto max-w-[88rem] px-6 py-20 sm:px-10'}>
            <SectionHeader
              title={'Every feature, every plan.'}
              subtitle={'No feature tiers, no add-ons, no surprises.'}
            />

            <div className={'mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4'}>
              {includedGroups.map((group, i) => (
                <motion.div
                  key={group.title}
                  initial={{opacity: 0, y: 12}}
                  whileInView={{opacity: 1, y: 0}}
                  viewport={{once: true, margin: '-10%'}}
                  transition={{duration: 0.5, delay: i * 0.06, ease: [0.22, 1, 0.36, 1]}}
                  className={'rounded-card bg-tile p-6 sm:p-7'}
                >
                  <h3 className={'font-display text-lg font-semibold text-neutral-900'}>{group.title}</h3>
                  <ul className={'mt-5 flex flex-col gap-3'}>
                    {group.items.map(item => (
                      <li key={item} className={'flex items-start gap-2.5 text-ui text-neutral-700'}>
                        <Check
                          aria-hidden
                          strokeWidth={2.25}
                          className={'mt-0.5 h-4 w-4 flex-shrink-0 text-neutral-900'}
                        />
                        {item}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Dedicated IPs. Linked from the homepage's mail path section. */}
        <section id={'dedicated-ips'} className={'scroll-mt-24 border-t border-neutral-200'}>
          <div className={'mx-auto max-w-[88rem] px-6 py-20 sm:px-10'}>
            <div className={'grid gap-12 lg:grid-cols-2 lg:gap-16'}>
              <div>
                <div className={'mb-4 inline-flex items-center gap-2 text-label text-neutral-500'}>
                  <Server aria-hidden className={'h-3.5 w-3.5'} />
                  For high-volume senders
                </div>
                <SectionHeader
                  title={'Dedicated IPs, with a person behind them.'}
                  subtitle={`Once you send at volume, your reputation can be yours alone. ${BRAND} gives you IPs of your own, warms them for you, and puts a deliverability manager on your account.`}
                />

                <dl className={'mt-10 grid gap-px overflow-hidden rounded-card bg-neutral-200 sm:grid-cols-3'}>
                  {dedicatedTerms.map(term => (
                    <div key={term.value} className={'bg-tile p-6'}>
                      <dt
                        className={
                          'font-display text-3xl font-extrabold tracking-[-0.03em] text-neutral-900 tabular-nums'
                        }
                      >
                        {term.value}
                      </dt>
                      <dd className={'mt-2 text-ui text-neutral-600'}>{term.label}</dd>
                    </div>
                  ))}
                </dl>

                <p className={'mt-6 text-ui text-neutral-600'}>
                  Below that volume, shared IPs deliver better: they stay warm with mail from many senders, and
                  transactional and marketing already go out on separate ones. Dedicated IPs are priced per IP on top of
                  the per-email rate.
                </p>

                <motion.a
                  href={`mailto:${SALES_EMAIL}?subject=${encodeURIComponent('Dedicated IPs')}`}
                  whileHover={{scale: 1.02}}
                  whileTap={{scale: 0.98}}
                  className={
                    'mt-8 inline-block rounded-full bg-neutral-900 px-6 py-3 text-center text-ui font-semibold text-white transition hover:bg-neutral-800'
                  }
                >
                  Talk to us
                </motion.a>
              </div>

              <motion.div
                initial={{opacity: 0, y: 12}}
                whileInView={{opacity: 1, y: 0}}
                viewport={{once: true, margin: '-10%'}}
                transition={{duration: 0.5, ease: [0.22, 1, 0.36, 1]}}
                className={'rounded-card bg-tile p-8 sm:p-10'}
              >
                <h3 className={'font-display text-lg font-semibold text-neutral-900'}>What you get</h3>
                <ul className={'mt-6 flex flex-col gap-4'}>
                  {dedicatedIncluded.map(item => (
                    <li key={item} className={'flex items-start gap-3 text-ui text-neutral-700'}>
                      <Check
                        aria-hidden
                        strokeWidth={2.25}
                        className={'mt-0.5 h-4 w-4 flex-shrink-0 text-neutral-900'}
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
            </div>
          </div>
        </section>

        <FAQSection faqs={faqs} schemaId={'faq-schema-pricing'} />

        {/* CTA */}
        <FeatureCTA title={'Start sending in 5 minutes.'} body={'Start free. No credit card required.'} />
      </main>

      <Footer />
    </>
  );
}
