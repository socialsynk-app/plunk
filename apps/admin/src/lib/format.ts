import dayjs from 'dayjs';

/** Rates arrive as percentages; null means no data. */
export const pct = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined ? '—' : `${v.toFixed(digits).replace(/\.?0+$/, '')}%`;

export const num = (v: number | null | undefined): string =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US');

export function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {style: 'currency', currency}).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export const dateTime = (iso: string | null | undefined): string => (iso ? dayjs(iso).format('D MMM YYYY, HH:mm') : '—');
export const dateOnly = (iso: string | null | undefined): string => (iso ? dayjs(iso).format('D MMM YYYY') : '—');
export const ymd = (d: dayjs.Dayjs) => d.format('YYYY-MM-DD');
