import React, {useId, useState} from 'react';

/**
 * What a month costs at a given volume.
 *
 * "$0.25 per 1,000" is a rate, and a rate makes the reader do the sum. The
 * slider does it for them at the volume they actually send. It covers Plunk
 * only: the competitors' plans are tiered, so scaling their per-email price
 * linearly across the range would print figures none of them charge.
 *
 * Stops are spaced roughly by orders of magnitude, so a 5,000 sender and a
 * 5,000,000 sender both get a useful range of the track.
 */

const PRICE_PER_THOUSAND = 0.25;
const FREE_ALLOWANCE = 3000;
const STOPS = [
  1000, 3000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000,
];

const count = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', minimumFractionDigits: 2});

export function CostCalculator() {
  const id = useId();
  const [index, setIndex] = useState(STOPS.indexOf(50000));
  const emails = STOPS[index]!;
  const free = emails <= FREE_ALLOWANCE;
  const cost = (emails / 1000) * PRICE_PER_THOUSAND;

  return (
    <div className={'rounded-card bg-tile p-8 sm:p-10'}>
      <div className={'flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between'}>
        <div>
          <label htmlFor={id} className={'text-ui text-neutral-600'}>
            Emails per month
          </label>
          <p className={'mt-2 font-display text-4xl font-extrabold tracking-[-0.03em] text-neutral-900 tabular-nums'}>
            {count.format(emails)}
          </p>
        </div>
        <div className={'sm:text-right'} aria-live={'polite'}>
          <p className={'text-ui text-neutral-600'}>{free ? 'On the free plan' : 'On pay as you grow'}</p>
          <p className={'mt-2 font-display text-4xl font-extrabold tracking-[-0.03em] text-neutral-900 tabular-nums'}>
            {free ? '$0' : money.format(cost)}
            <span className={'ml-2 text-lg font-normal tracking-normal text-neutral-500'}>/ month</span>
          </p>
        </div>
      </div>

      <input
        id={id}
        type={'range'}
        min={0}
        max={STOPS.length - 1}
        step={1}
        value={index}
        onChange={e => setIndex(Number(e.target.value))}
        aria-valuetext={`${count.format(emails)} emails per month`}
        className={'mt-8 w-full cursor-pointer accent-neutral-900'}
      />
      <div className={'mt-2 flex justify-between text-label text-neutral-500 tabular-nums'}>
        <span>{count.format(STOPS[0]!)}</span>
        <span>{count.format(STOPS[STOPS.length - 1]!)}</span>
      </div>

      {/* The paid plan bills every email from the first one; the free plan is
          a separate plan, not an allowance on the paid one. */}
      <p className={'mt-6 text-ui text-neutral-600'}>
        {free
          ? 'Up to 3,000 emails a month is free, with no daily cap and Plunk branding on emails.'
          : `${count.format(emails)} emails at $0.25 per 1,000. Billed monthly for what you send, with no minimum.`}
      </p>
    </div>
  );
}
