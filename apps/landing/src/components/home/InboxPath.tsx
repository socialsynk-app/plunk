import {motion, useReducedMotion} from 'framer-motion';
import {Gauge, Inbox, Mail, RotateCcw, ShieldCheck, Server} from 'lucide-react';
import React from 'react';

import {SnippetIcon, SnippetRow, StatusPill, UICard} from '../snippets/fragments';

/**
 * The homepage's argument, drawn: what happens to one message between send and
 * the inbox. Every state shown is one the service actually checks or acts on;
 * nothing here promises a placement rate.
 */

/** One password reset, from the API call to Gmail's inbox. */
export function InboxHero() {
  const still = useReducedMotion();
  const checks = ['SPF', 'DKIM', 'DMARC'];

  return (
    <div className={'relative mx-auto flex max-w-4xl flex-col items-stretch gap-4 md:flex-row md:items-center'}>
      <motion.div
        initial={still ? false : {opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.6, ease: [0.22, 1, 0.36, 1]}}
        className={'md:w-1/3'}
      >
        <UICard className={'p-4'}>
          <SnippetRow icon={Mail} label={'Transactional'} title={'Password reset'} />
          <p className={'mt-3 border-t border-neutral-100 pt-3 text-label text-neutral-500'}>To ana@gmail.com</p>
        </UICard>
      </motion.div>

      <span aria-hidden className={'mx-auto h-4 w-px bg-neutral-300 md:h-px md:w-8'} />

      <motion.div
        initial={still ? false : {opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.6, delay: 0.12, ease: [0.22, 1, 0.36, 1]}}
        className={'md:w-1/3'}
      >
        <UICard className={'p-4'}>
          <p className={'text-label text-neutral-500'}>Authentication</p>
          <ul className={'mt-2 flex flex-col gap-2'}>
            {checks.map(check => (
              <li key={check} className={'flex items-center justify-between gap-3'}>
                <span className={'text-ui text-neutral-700'}>{check}</span>
                <StatusPill tone={'ok'}>Pass</StatusPill>
              </li>
            ))}
          </ul>
        </UICard>
      </motion.div>

      <span aria-hidden className={'mx-auto h-4 w-px bg-neutral-300 md:h-px md:w-8'} />

      <motion.div
        initial={still ? false : {opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.6, delay: 0.24, ease: [0.22, 1, 0.36, 1]}}
        className={'md:w-1/3'}
      >
        <UICard className={'p-4'}>
          <SnippetRow
            icon={Inbox}
            label={'Gmail'}
            title={'Inbox'}
            trailing={<StatusPill tone={'ok'}>Delivered</StatusPill>}
          />
          <p className={'mt-3 border-t border-neutral-100 pt-3 text-label tabular-nums text-neutral-500'}>
            Accepted by gmail.com
          </p>
        </UICard>
      </motion.div>
    </div>
  );
}

const steps: {icon: React.ElementType; title: string; body: string}[] = [
  {
    icon: ShieldCheck,
    title: 'Authenticated',
    body: 'Every message is DKIM-signed for your domain, with SPF and a return path on your domain too. Nothing sends from a domain until its records check out.',
  },
  {
    icon: Server,
    title: 'Sent from a watched pool',
    body: 'Mail leaves from IP addresses we run. Transactional and marketing go out on separate IPs, so a campaign never slows a password reset.',
  },
  {
    icon: Gauge,
    title: 'Paced per inbox provider',
    body: 'Gmail, Outlook and Yahoo each get mail at the rate they accept. New IPs are warmed up day by day instead of being thrown at full volume.',
  },
  {
    icon: RotateCcw,
    title: 'Feedback acted on',
    body: 'A hard bounce, a spam complaint or an unsubscribe, by link or by email, takes the address off your marketing mail at once. You never mail it again by accident.',
  },
];

/** The four things that happen after send, in the order they happen. */
export function SendSteps() {
  const still = useReducedMotion();

  return (
    <ol className={'grid gap-6 sm:grid-cols-2 lg:grid-cols-4'}>
      {steps.map((step, i) => (
        <motion.li
          key={step.title}
          initial={still ? false : {opacity: 0, y: 10}}
          whileInView={{opacity: 1, y: 0}}
          viewport={{once: true, margin: '-8%'}}
          transition={{duration: 0.45, delay: i * 0.06, ease: [0.22, 1, 0.36, 1]}}
          className={'rounded-card bg-tile p-6'}
        >
          <div className={'flex items-center justify-between'}>
            <SnippetIcon icon={step.icon} />
            <span className={'text-label tabular-nums text-neutral-500'}>{String(i + 1).padStart(2, '0')}</span>
          </div>
          <h3 className={'mt-5 font-display text-lead font-bold tracking-[-0.02em] text-neutral-900'}>{step.title}</h3>
          <p className={'mt-2 text-ui leading-relaxed text-neutral-600'}>{step.body}</p>
        </motion.li>
      ))}
    </ol>
  );
}

/** The records a domain publishes once, and what each one is for. */
export function DnsRecordsFragment() {
  const records = [
    {type: 'TXT', name: 'DKIM', purpose: 'Signs every message'},
    {type: 'TXT', name: 'SPF', purpose: 'Names our servers as yours'},
    {type: 'MX', name: 'Return path', purpose: 'Bounces come back to us'},
    {type: 'TXT', name: 'DMARC', purpose: 'Tells inboxes what to trust'},
  ];

  return (
    <UICard className={'w-full max-w-sm p-4'}>
      <div className={'flex items-center justify-between gap-3'}>
        <span className={'text-ui font-semibold text-neutral-900'}>yourapp.com</span>
        <StatusPill tone={'ok'}>Verified</StatusPill>
      </div>
      <ul className={'mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4'}>
        {records.map(record => (
          <li key={record.name} className={'flex items-center gap-3'}>
            <span className={'w-9 shrink-0 font-mono text-label text-neutral-500'}>{record.type}</span>
            <span className={'min-w-0 flex-1'}>
              <span className={'block text-ui font-semibold text-neutral-900'}>{record.name}</span>
              <span className={'block truncate text-label text-neutral-500'}>{record.purpose}</span>
            </span>
          </li>
        ))}
      </ul>
    </UICard>
  );
}

/** Two queues on two sets of IPs: the campaign backlog does not hold up the reset. */
export function StreamsFragment() {
  const streams = [
    {label: 'Transactional', title: 'Password reset', status: 'Delivered', tone: 'ok' as const, fill: '8%'},
    {label: 'Marketing', title: 'November newsletter', status: '41,200 queued', tone: 'neutral' as const, fill: '62%'},
  ];

  return (
    <UICard className={'w-full max-w-sm p-4'}>
      <ul className={'flex flex-col gap-4'}>
        {streams.map(stream => (
          <li key={stream.label}>
            <SnippetRow
              icon={Mail}
              label={stream.label}
              title={stream.title}
              trailing={<StatusPill tone={stream.tone}>{stream.status}</StatusPill>}
            />
            <div className={'mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100'}>
              <div className={'h-full rounded-full bg-neutral-900'} style={{width: stream.fill}} />
            </div>
          </li>
        ))}
      </ul>
      <p className={'mt-4 border-t border-neutral-100 pt-3 text-label text-neutral-500'}>
        Separate IPs, separate queues
      </p>
    </UICard>
  );
}

/** The two unsubscribe routes Gmail and Yahoo ask bulk senders for. */
export function UnsubscribeHeaderFragment() {
  return (
    <UICard className={'w-full max-w-sm p-4'}>
      <p className={'text-label text-neutral-500'}>Every marketing email carries</p>
      <ul className={'mt-3 flex flex-col gap-2'}>
        {['One-click unsubscribe', 'Unsubscribe by email', 'A manage-preferences page'].map(item => (
          <li key={item} className={'flex items-center justify-between gap-3'}>
            <span className={'text-ui text-neutral-700'}>{item}</span>
            <StatusPill tone={'ok'}>Included</StatusPill>
          </li>
        ))}
      </ul>
    </UICard>
  );
}

/** What a bounce or a complaint does to the address, the moment it arrives. */
export function SuppressionFragment() {
  const events = [
    {email: 'old@company.com', event: 'Hard bounce'},
    {email: 'sam@mail.com', event: 'Marked as spam'},
  ];

  return (
    <UICard className={'w-full max-w-sm p-4'}>
      <ul className={'flex flex-col gap-3'}>
        {events.map(row => (
          <li key={row.email} className={'flex items-center justify-between gap-3'}>
            <span className={'min-w-0'}>
              <span className={'block truncate text-ui font-semibold text-neutral-900'}>{row.email}</span>
              <span className={'block text-label text-neutral-500'}>{row.event}</span>
            </span>
            <StatusPill tone={'err'}>Stopped</StatusPill>
          </li>
        ))}
      </ul>
      <p className={'mt-4 border-t border-neutral-100 pt-3 text-label text-neutral-500'}>Off your marketing mail</p>
    </UICard>
  );
}

/** A dedicated IP partway through its warmup: volume rises only as reputation does. */
export function WarmupFragment() {
  const days = [
    {day: 'Day 1', volume: 'Starts small', fill: '2%'},
    {day: 'Day 7', volume: 'Rising', fill: '5%'},
    {day: 'Day 14', volume: 'Rising', fill: '20%'},
    {day: 'Day 21', volume: 'Rising', fill: '50%'},
    {day: 'Day 28', volume: 'Full volume', fill: '100%'},
  ];

  return (
    <UICard className={'w-full max-w-sm p-4'}>
      <div className={'flex items-center justify-between gap-3'}>
        <span className={'text-ui font-semibold text-neutral-900'}>IP warmup schedule</span>
        <StatusPill tone={'ok'}>On schedule</StatusPill>
      </div>
      <dl className={'mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4'}>
        {days.map(row => (
          <div key={row.day}>
            <div className={'flex items-baseline justify-between text-ui'}>
              <dt className={'text-neutral-600'}>{row.day}</dt>
              <dd className={'font-semibold text-neutral-900 tabular-nums'}>{row.volume}</dd>
            </div>
            <div className={'mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100'}>
              <div className={'h-full rounded-full bg-neutral-900'} style={{width: row.fill}} />
            </div>
          </div>
        ))}
      </dl>
    </UICard>
  );
}
