import {motion, useReducedMotion} from 'framer-motion';
import React from 'react';

import {BRAND} from '../../lib/brand';

/**
 * How mail leaves: the part of the service the product screenshots cannot show.
 *
 * The rest of the page is the application. This section is the path a message
 * takes after send — servers, addresses, reputation, and the people on them —
 * and says so without naming the software underneath. The copy follows the
 * waitlist page, minus its pre-launch lines (the rate is published here).
 */

const docket: {label: string; value: string}[] = [
  {label: 'Product', value: `${BRAND}. One contact list for transactional mail, campaigns, and workflows.`},
  {label: 'Transport', value: 'Mail servers we operate. Not a rented shared sending service.'},
  {label: 'Shared senders', value: 'One pool. We watch it, and remove a sender who starts to hurt it.'},
  {label: 'High volume', value: 'A dedicated IP used by that sender only, warmed with you.'},
  {label: 'Support', value: 'A person with more than ten years in delivery, on the account with you.'},
];

const points: {title: string; body: string}[] = [
  {
    title: 'IP reputation',
    body: 'We hold the addresses mail leaves from. A sender whose bounces or complaints climb is taken off the shared pool before it becomes the next sender’s problem.',
  },
  {
    title: 'Deliverability for small senders too',
    body: 'Authentication is part of the service and shared IPs are watched. High volume is not the only mail that gets a clean path.',
  },
  {
    title: 'Dedicated IPs',
    body: 'High-volume senders get their own address. Nobody else sends from it. We provision it, warm it, and stay on the reputation with you.',
  },
  {
    title: 'A person, not a ticket queue',
    body: 'Someone who has spent more than ten years keeping mail out of spam will look at your domain, your DNS, and your complaint rate with you.',
  },
  {
    title: 'One list',
    body: 'Transactional mail, campaigns, and workflows share the same contacts. An unsubscribe stops the marketing in all three.',
  },
  {
    title: 'Pause, then come back',
    body: 'A recipient can pause mail for a few weeks or a year instead of unsubscribing. A hard bounce or a complaint cancels the pause.',
  },
  {
    title: 'A bad address stops',
    body: 'A hard bounce or a complaint takes that address off marketing mail. A project whose rates climb past the line stops sending, so the shared addresses stay usable.',
  },
  {
    title: 'A cap on each kind of mail',
    body: 'Transactional sends, campaigns, workflows, and inbound mail are capped on their own. A runaway campaign stops at its cap; password resets keep going.',
  },
];

export function MailPath() {
  const still = useReducedMotion();

  return (
    <div className={'grid gap-12 lg:grid-cols-12 lg:gap-16'}>
      {/* The docket: the whole service in five lines, before the eight reasons. */}
      <div className={'lg:col-span-5'}>
        <div className={'rounded-card bg-tile p-6 sm:p-8 lg:sticky lg:top-28'}>
          <div className={'flex items-center justify-between gap-4'}>
            <p className={'text-label text-neutral-500'}>Delivery docket</p>
            <span className={'inline-flex items-center gap-2 text-label text-neutral-700'}>
              <span className={'h-2 w-2 rounded-full bg-ok'} aria-hidden />
              In transit
            </span>
          </div>
          <dl className={'mt-6 divide-y divide-neutral-200'}>
            {docket.map(row => (
              <div key={row.label} className={'grid gap-1 py-4 sm:grid-cols-3 sm:gap-4'}>
                <dt className={'text-ui font-semibold text-neutral-900'}>{row.label}</dt>
                <dd className={'text-ui text-neutral-600 sm:col-span-2'}>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <ol className={'grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:col-span-7'}>
        {points.map((point, i) => (
          <motion.li
            key={point.title}
            initial={still ? false : {opacity: 0, y: 10}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, margin: '-8%'}}
            transition={{duration: 0.45, delay: (i % 2) * 0.05, ease: [0.22, 1, 0.36, 1]}}
            className={'border-t border-neutral-200 pt-5'}
          >
            <span className={'text-label tabular-nums text-neutral-500'}>{String(i + 1).padStart(2, '0')}</span>
            <h3 className={'mt-2 font-display text-lead font-bold tracking-[-0.02em] text-neutral-900'}>
              {point.title}
            </h3>
            <p className={'mt-2 text-ui leading-relaxed text-neutral-600'}>{point.body}</p>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}
