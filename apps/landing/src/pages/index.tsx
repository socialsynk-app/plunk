import {
  CampaignsFragment,
  ClaimTiles,
  DnsRecordsFragment,
  EditorVariablesFragment,
  FAQSection,
  FeatureCTA,
  FeatureRow,
  Footer,
  InboundFragment,
  InboxHero,
  MailPath,
  Navbar,
  PRICE_ROWS,
  PriceComparison,
  ReputationFragment,
  SectionHeader,
  SegmentSnippets,
  SendSteps,
  SmtpClientsFragment,
  StreamsFragment,
  SuppressionFragment,
  TemplateSendFragment,
  UnsubscribeHeaderFragment,
  ValidationFragment,
  WarmupFragment,
  WorkflowSnippets,
} from '../components';
import type {Claim, FAQ} from '../components';
import {motion} from 'framer-motion';
import {DASHBOARD_URI, WIKI_URI} from '../lib/constants';
import React from 'react';
import {NextSeo} from 'next-seo';
import Link from 'next/link';
import {ArrowRight} from 'lucide-react';

/**
 * The homepage sells one thing: mail that arrives. The product (workflows,
 * segments, campaigns) comes after the delivery story, because it is the part
 * every competitor also has. Customer logos and testimonials from the original
 * Plunk site are gone; they were someone else's customers.
 */

/** The one label for the one action. */
const SIGNUP_LABEL = 'Start for free';
const SIGNUP_HREF = `${DASHBOARD_URI}/auth/signup`;

const SEO_TITLE = 'Plunk — Email that reaches the inbox';
const SEO_DESCRIPTION =
  'Transactional email, campaigns and workflows on mail servers we run and watch. Authenticated for your domain, separate streams, bounces and complaints acted on at once. $0.25 per 1,000 emails.';
const OG_IMAGE = 'https://www.useplunk.com/api/og?title=Email+that+reaches+the+inbox';

/** Each delivery claim, drawn. Every one is something the service does on every send. */
const deliverability: Claim[] = [
  {
    title: 'Authenticated for your domain',
    copy: 'DKIM, SPF, a return path and DMARC on your domain, checked before your first send.',
    fragment: <DnsRecordsFragment />,
  },
  {
    title: 'Transactional mail never waits',
    copy: 'Resets and receipts leave on their own IPs and queue, however big the campaign behind them.',
    fragment: <StreamsFragment />,
  },
  {
    title: 'Bulk-sender rules, met',
    copy: 'One-click and email unsubscribe on every marketing message, as Gmail and Yahoo require.',
    fragment: <UnsubscribeHeaderFragment />,
  },
  {
    title: 'Bad addresses stop at once',
    copy: 'A hard bounce or a spam complaint takes the address off your marketing mail the moment it arrives.',
    fragment: <SuppressionFragment />,
  },
  {
    title: 'Reputation, watched',
    copy: 'Bounce and complaint rates tracked per project, with a warning in your dashboard before sending is paused.',
    fragment: <ReputationFragment />,
  },
  {
    title: 'Dedicated IPs, warmed with you',
    copy: 'High-volume senders get an address of their own, ramped day by day instead of all at once.',
    fragment: <WarmupFragment />,
  },
];

/** The rest of the product, one tile each. */
const moreFeatures: Claim[] = [
  {
    title: 'Transactional email',
    copy: 'One API call with a template and the contact’s data. Delivery events come back per message.',
    fragment: <TemplateSendFragment />,
    href: '/features/transactional-email',
  },
  {
    title: 'Campaigns and analytics',
    copy: 'Broadcast to any segment, then see delivery, opens and clicks per send.',
    fragment: <CampaignsFragment />,
    href: '/features/campaigns',
  },
  {
    title: 'Inbound email',
    copy: 'Every address at your domain receives. Replies become contacts and can start workflows.',
    fragment: <InboundFragment />,
    href: '/features/inbound-email',
  },
  {
    title: 'Email editor',
    copy: 'Visual or HTML, with contact fields and fallbacks built in.',
    fragment: <EditorVariablesFragment />,
    href: '/features/email-editor',
  },
  {
    title: 'SMTP',
    copy: 'Point any existing client or framework at us without changing code.',
    fragment: <SmtpClientsFragment />,
    href: '/features/smtp',
  },
  {
    title: 'Email validation',
    copy: 'Catch typos, disposable domains and missing MX records before they become bounces.',
    fragment: <ValidationFragment />,
    href: '/tools/verify-email',
  },
];

const faqs: FAQ[] = [
  {
    question: 'Can you guarantee my email lands in the inbox?',
    answer:
      'Nobody honestly can: Gmail, Outlook and Yahoo decide, partly on what you send and who you send it to. What we control is everything else. Your mail is authenticated for your domain, leaves from IP addresses we watch, is paced to what each provider accepts, and stops going to addresses that bounce or complain. We will also look at your setup with you when placement drops.',
  },
  {
    question: 'Who runs the mail servers?',
    answer:
      'We do. Mail leaves from servers and IP addresses we operate, not from a rented shared sending service. We watch the shared pool, take a sender off it when their bounces or complaints climb, and the people doing it have spent more than ten years on email delivery.',
  },
  {
    question: 'Will a big campaign slow down my password resets?',
    answer:
      'No. Transactional and marketing mail go out on separate IP addresses and separate queues. A campaign to your whole list does not delay a reset, a receipt or a login code.',
  },
  {
    question: 'What do I need to set up?',
    answer:
      'A few DNS records on your domain: DKIM, SPF, a return-path MX and, if you have none, DMARC. The dashboard lists each one and checks DKIM, SPF and the return path. Nothing sends from a domain until they verify.',
  },
  {
    question: 'Do you meet the Gmail and Yahoo bulk-sender requirements?',
    answer:
      'Yes, on the parts a sending service controls: SPF, DKIM and DMARC alignment on your domain, one-click unsubscribe (RFC 8058) plus unsubscribe by email on marketing mail, and unsubscribes honoured at once. Keeping your spam-complaint rate under 0.3% is shared work, and we show you the number.',
  },
  {
    question: 'Can I get a dedicated IP?',
    answer:
      'Yes, if you send enough volume to keep one warm. We set it up with you and stay on the warmup and the reputation. It is the same product, with every feature, on an address nobody else sends from.',
  },
  {
    question: 'What does it cost?',
    answer:
      'There are two plans. The free one covers 3,000 emails a month, with no daily cap, and carries Plunk branding. The paid one is $0.25 per 1,000 emails with no branding and no feature tiers. Contacts are unlimited on both, so storing a million you never mail costs nothing.',
  },
];

export default function Index() {
  return (
    <>
      <NextSeo
        canonical="https://www.useplunk.com"
        title={SEO_TITLE}
        description={SEO_DESCRIPTION}
        openGraph={{
          url: 'https://www.useplunk.com',
          title: SEO_TITLE,
          description: SEO_DESCRIPTION,
          images: [{url: OG_IMAGE, width: 1200, height: 630, alt: SEO_TITLE}],
        }}
      />
      {/* Plain `<script>` tags, not `next/script`, so the structured data is in
          the server-rendered HTML. */}
      <script
        id={`corp-schema-index`}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            'name': 'Plunk',
            'url': 'https://www.useplunk.com',
            'logo': 'https://www.useplunk.com/assets/logo.png',
          }),
        }}
      />
      <script
        id={`website-schema-index`}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            'name': 'Plunk',
            'url': 'https://www.useplunk.com',
          }),
        }}
      />
      <script
        id={`software-schema-index`}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            'name': 'Plunk',
            'url': 'https://www.useplunk.com',
            'description': SEO_DESCRIPTION,
            'image': OG_IMAGE,
            'applicationCategory': 'BusinessApplication',
            'applicationSubCategory': 'Email Delivery Service',
            'operatingSystem': 'Web',
            'offers': {
              '@type': 'Offer',
              'price': '0',
              'priceCurrency': 'EUR',
              'priceSpecification': {
                '@type': 'UnitPriceSpecification',
                'price': '0.00025',
                'priceCurrency': 'USD',
                'unitText': 'email',
              },
            },
            'featureList':
              'Transactional Email, Email Deliverability, DKIM/SPF/DMARC Authentication, Dedicated IPs, IP Warmup, Bounce and Complaint Handling, One-Click Unsubscribe, Campaigns, Workflow Automation, Segmentation, Inbound Email',
          }),
        }}
      />

      <Navbar />

      <div>
        <main className={'text-neutral-800'}>
          {/* ========== HERO ==========
              The promise, then one message drawn from send to inbox. */}
          <section className={'relative overflow-hidden'}>
            <div className={'mx-auto max-w-[88rem] px-6 pb-20 pt-20 sm:px-10 sm:pt-28 lg:pb-28'}>
              <div className={'hero-enter mx-auto max-w-5xl text-center'}>
                <h1
                  className={
                    'font-display text-display font-extrabold leading-none tracking-[-0.04em] text-neutral-900'
                  }
                >
                  Email that reaches
                  <br />
                  the inbox
                </h1>
                <p className={'mx-auto mt-8 max-w-2xl text-lg leading-relaxed text-neutral-600 sm:text-xl'}>
                  Password resets, receipts and campaigns, sent from mail servers we run and watch. Authenticated for
                  your domain, paced for every inbox provider, and kept off the paths that end in spam.
                </p>

                <div className={'mt-10 flex flex-wrap justify-center gap-3'}>
                  <motion.a
                    whileHover={{scale: 1.015}}
                    whileTap={{scale: 0.985}}
                    href={SIGNUP_HREF}
                    className={
                      'group inline-flex items-center gap-2 rounded-full bg-neutral-900 px-8 py-4 text-base font-semibold text-white transition hover:bg-neutral-800'
                    }
                  >
                    {SIGNUP_LABEL}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </motion.a>
                  <Link
                    href={'#deliverability'}
                    className={
                      'inline-flex items-center gap-2 rounded-full border border-neutral-300 bg-white px-8 py-4 text-base font-semibold text-neutral-900 transition hover:border-neutral-900'
                    }
                  >
                    How delivery works
                  </Link>
                </div>
              </div>

              <div className={'mt-16 rounded-card bg-tile px-6 py-12 sm:mt-20 sm:px-10 sm:py-16'} data-nosnippet>
                <InboxHero />
              </div>
            </div>
          </section>

          {/* ========== AFTER SEND ==========
              The four things that happen to every message, in order. */}
          <section id={'deliverability'} className={'mx-auto max-w-[88rem] scroll-mt-16 px-6 py-24 sm:px-10 sm:py-32'}>
            <SectionHeader
              title={'What happens'}
              titleAccent={'after you press send.'}
              subtitle={
                'Most sending services hand your message to the internet and report back. Inbox placement is decided in the steps in between, so those are the steps we run ourselves.'
              }
            />
            <div className={'mt-14'}>
              <SendSteps />
            </div>
          </section>

          {/* ========== DELIVERABILITY, SHOWN ========== */}
          <section className={'mx-auto max-w-[88rem] px-6 py-24 sm:px-10 sm:py-32'}>
            <SectionHeader
              title={'Deliverability is'}
              titleAccent={'the product.'}
              subtitle={'Not an add-on or a higher tier. Every plan, every send.'}
            />
            <div className={'mt-14 flex flex-col gap-16'}>
              <ClaimTiles items={deliverability.slice(0, 3)} />
              <ClaimTiles items={deliverability.slice(3)} />
            </div>
          </section>

          {/* ========== THE MAIL PATH ==========
              The servers, the addresses and the people on them. */}
          <section id={'mail-path'} className={'mx-auto max-w-[88rem] scroll-mt-16 px-6 py-24 sm:px-10 sm:py-32'}>
            <SectionHeader
              title={'The mail path'}
              titleAccent={'is ours.'}
              subtitle={
                'We operate the servers, the addresses, and the reputation on them, so a small sender and a large one both leave on a path somebody is actually watching.'
              }
            />
            <div className={'mt-14'}>
              <MailPath />
            </div>
            <Link
              href={'/pricing#dedicated-ips'}
              className={
                'group mt-12 inline-flex items-center gap-2 text-ui font-semibold text-neutral-900 underline-offset-4 hover:underline'
              }
            >
              Dedicated IPs for high volume
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2} />
            </Link>
          </section>

          {/* ========== THE PRODUCT ==========
              Everything that decides what to send, on one contact list. */}
          <section className={'mx-auto max-w-[88rem] px-6 py-24 sm:px-10 sm:py-32'}>
            <SectionHeader
              title={'Every email you send,'}
              titleAccent={'one contact list.'}
              subtitle={
                'Transactional mail, campaigns and workflows share the same contacts, so an unsubscribe or a bounce is honoured everywhere at once.'
              }
            />

            <div className={'mt-16 flex flex-col gap-20 sm:gap-28'}>
              <FeatureRow
                eyebrow={'Workflows'}
                title={'Automation you can see end to end'}
                body={
                  'Start a sequence from anything a contact does in your product. The emails, the waiting and the branching run from there.'
                }
                href={'/features/workflows'}
                linkLabel={'How workflows work'}
                artifact={<WorkflowSnippets />}
              />

              <FeatureRow
                eyebrow={'Segments'}
                title={'Audiences that stay current'}
                body={
                  'A segment is a query, re-run every time you use it. The same campaign sent tomorrow reaches tomorrow’s audience.'
                }
                href={'/features/segments'}
                linkLabel={'How segments work'}
                reversed
                artifact={<SegmentSnippets />}
              />
            </div>

            <div className={'mt-24 flex flex-col gap-16 sm:mt-32'}>
              <h3 className={'font-display text-h3 font-bold tracking-[-0.025em] text-neutral-900'}>
                Also in every plan
              </h3>
              <ClaimTiles items={moreFeatures.slice(0, 3)} />
              <ClaimTiles items={moreFeatures.slice(3)} />
            </div>
          </section>

          {/* ========== PRICING ========== */}
          <section>
            <div className={'mx-auto max-w-[88rem] px-6 py-24 text-center sm:px-10 sm:py-32'}>
              <motion.div
                initial={{opacity: 0, y: 16}}
                whileInView={{opacity: 1, y: 0}}
                viewport={{once: true, margin: '-10%'}}
                transition={{duration: 0.6, ease: [0.22, 1, 0.36, 1]}}
              >
                <h2
                  className={'font-display text-h2 font-extrabold leading-[1.05] tracking-[-0.03em] text-neutral-900'}
                >
                  Good delivery, one price.
                </h2>
                <p className={'mx-auto mt-6 max-w-[46ch] text-lead text-neutral-600'}>
                  Pay per email sent. Contacts are free, however many you store.
                </p>

                <div className={'mt-14 flex items-baseline justify-center gap-3 text-neutral-900'}>
                  <span className={'font-display text-7xl font-extrabold tracking-[-0.035em] sm:text-8xl'}>$0.25</span>
                  <span className={'text-xl text-neutral-500 sm:text-2xl'}>/ 1,000 emails</span>
                </div>
                {/* Two separate plans, not an allowance on the paid one. */}
                <p className={'mx-auto mt-6 max-w-[44ch] text-neutral-600'}>
                  Or stay on the free plan: 3,000 emails a month, unlimited contacts.
                </p>
              </motion.div>

              <div className={'mx-auto mt-20 max-w-3xl text-left'}>
                <p className={'mb-6 text-center text-ui text-neutral-500'}>For the same plan, others charge</p>
                <PriceComparison rows={PRICE_ROWS} note={'Based on plans matching Plunk at 10,000 emails per month.'} />
              </div>

              <div className={'mt-16 flex flex-wrap justify-center gap-3'}>
                <motion.a
                  whileHover={{scale: 1.015}}
                  whileTap={{scale: 0.985}}
                  href={SIGNUP_HREF}
                  className={
                    'inline-flex items-center gap-2 rounded-full bg-neutral-900 px-7 py-3.5 text-ui font-semibold text-white transition hover:bg-neutral-800'
                  }
                >
                  {SIGNUP_LABEL}
                  <ArrowRight className="h-4 w-4" />
                </motion.a>
                <Link
                  href={'/pricing'}
                  className={
                    'rounded-full border border-neutral-300 bg-white px-7 py-3.5 text-ui font-semibold text-neutral-900 transition hover:border-neutral-900'
                  }
                >
                  Pricing details
                </Link>
              </div>
            </div>
          </section>

          <FAQSection faqs={faqs} schemaId={'faq-schema-index'} />

          {/* ========== CTA ========== */}
          <FeatureCTA
            title={'Send your first email to the inbox today.'}
            secondary={{href: WIKI_URI, label: 'Read the docs', external: true}}
          />
        </main>
      </div>

      <Footer />
    </>
  );
}
