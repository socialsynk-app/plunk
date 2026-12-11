import {motion, useReducedMotion} from 'framer-motion';
import Image from 'next/image';
import React from 'react';
import plunkLogo from '../../../public/assets/logo.svg';
import {MailchimpMark, MailgunMark, SendGridMark} from './BrandMarks';

/**
 * What everyone charges per 1,000 emails, drawn to scale.
 *
 * Prices are stored per email but shown per 1,000. Per email they all read
 * "nought point nought nought something" ($0.00025, $0.002, ...), so the reader
 * has to count decimal places to learn the only thing the section is arguing —
 * that the others cost several times as much. Per 1,000 they are ordinary
 * dollar amounts, and a bar makes the multiple the first thing you see instead
 * of the last thing you work out.
 *
 * Plunk's bar is solid black and the rest are pale grey, so the comparison has a
 * subject. The multiples are stated as well as drawn, because "4x" is the
 * sentence a reader repeats to someone else and a bar length is not.
 */

export interface PriceRow {
  name: string;
  /** USD per email on the plan that matches Plunk's. */
  price: number;
  logo?: React.ReactNode;
}

/** Plunk's own mark, to sit beside the competitor glyphs in the price chart. */
const PlunkMark = () => (
  <Image src={plunkLogo} alt="" aria-hidden width={20} height={20} className={'h-5 w-5 flex-shrink-0'} />
);

/** The figures the home and pricing pages both quote, so they cannot drift apart. */
export const PRICE_ROWS: PriceRow[] = [
  {name: 'Plunk', price: 0.00025, logo: <PlunkMark />},
  {name: 'SendGrid', price: 0.002, logo: <SendGridMark />},
  {name: 'Mailgun', price: 0.003, logo: <MailgunMark />},
  {name: 'Mailchimp', price: 0.004, logo: <MailchimpMark />},
];

export function PriceComparison({rows, note}: {rows: PriceRow[]; note: string}) {
  const still = useReducedMotion();
  const max = Math.max(...rows.map(r => r.price));
  const base = Math.min(...rows.map(r => r.price));

  return (
    <figure className={'flex flex-col gap-3'}>
      {rows.map((row, i) => {
        const us = row.price === base;
        const multiple = row.price / base;
        return (
          <motion.div
            key={row.name}
            initial={still ? undefined : {opacity: 0, y: 8}}
            whileInView={still ? undefined : {opacity: 1, y: 0}}
            viewport={{once: true, margin: '-15%'}}
            transition={{duration: 0.4, delay: still ? 0 : i * 0.09, ease: [0.22, 1, 0.36, 1]}}
            className={'grid grid-cols-[7.5rem_1fr] items-center gap-4 sm:grid-cols-[9rem_1fr] sm:gap-5'}
          >
            <div className={`flex items-center gap-2.5 ${us ? 'text-neutral-900' : 'text-neutral-400'}`}>
              {row.logo}
              <span
                className={`truncate font-display font-semibold tracking-[-0.01em] ${
                  us ? 'text-neutral-900' : 'text-neutral-600'
                }`}
              >
                {row.name}
              </span>
            </div>

            {/* The bar and its readout share one track, with the price sitting
                just past the end of the bar rather than pinned to the far right
                of the container. Right-aligned figures put the numbers a few
                hundred pixels from the bars they label, which left a hole down
                the middle of the chart and made the comparison harder, not
                easier. Every bar is still measured from the same zero, which is
                what makes the lengths comparable.

                The bar's width is a fraction of the track *minus* the space the
                readout needs. Scaling against the full track meant the longest
                bar claimed 100% of it and pushed its own price label past the
                right edge of the section — visible at every viewport, not just
                narrow ones. */}
            <div className={'flex items-center gap-3'}>
              <motion.div
                initial={still ? undefined : {scaleX: 0}}
                whileInView={still ? undefined : {scaleX: 1}}
                viewport={{once: true, margin: '-15%'}}
                transition={{duration: 0.75, delay: still ? 0 : 0.1 + i * 0.09, ease: [0.22, 1, 0.36, 1]}}
                style={{width: `calc((100% - 7.5rem) * ${row.price / max})`}}
                className={`h-8 flex-shrink-0 origin-left rounded-md ${
                  us ? 'bg-neutral-900' : 'bg-neutral-200'
                }`}
              />
              <div className={'flex min-w-0 items-baseline gap-2 tabular-nums'}>
                <span className={`text-ui ${us ? 'font-semibold text-neutral-900' : 'text-neutral-600'}`}>
                  ${(row.price * 1000).toFixed(2)}
                </span>
                <span className={'text-label text-neutral-500'}>/ 1,000</span>
                <span className={'text-label text-neutral-500'}>{us ? 'base' : `${Math.round(multiple)}x`}</span>
              </div>
            </div>
          </motion.div>
        );
      })}

      <figcaption className={'mt-3'}>
        <span className={'text-label text-neutral-500'}>{note}</span>
      </figcaption>
    </figure>
  );
}
