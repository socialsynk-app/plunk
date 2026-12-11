/**
 * Background Job: MTA stats
 *
 * `refresh-today` (every 5 minutes) recomputes today's rollup, `finalize-yesterday` (00:10 UTC)
 * recomputes yesterday once late records have landed, `purge-events` (03:30 UTC) deletes raw
 * mta_events past MTA_EVENT_RETENTION_DAYS, and `backfill` rebuilds a date range on demand.
 * Every recompute replaces the day, so a retry or an overlap leaves the same numbers.
 */

import {type Job, Worker} from 'bullmq';
import signale from 'signale';

import {MtaStatsService} from '../services/MtaStatsService.js';
import {type MtaStatsJobData, mtaStatsQueue} from '../services/QueueService.js';

async function process(job: Job<MtaStatsJobData>) {
  switch (job.name) {
    case 'refresh-today':
      return {rows: await MtaStatsService.refreshToday()};
    case 'finalize-yesterday':
      return {rows: await MtaStatsService.finalizeYesterday()};
    case 'purge-events':
      return {purged: await MtaStatsService.purgeOldEvents()};
    case 'backfill': {
      const from = new Date(`${job.data.from}T00:00:00Z`);
      const to = new Date(`${job.data.to ?? job.data.from}T00:00:00Z`);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
        throw new Error('backfill needs from (and optionally to) as YYYY-MM-DD');
      }
      return MtaStatsService.backfill(from, to);
    }
    default:
      throw new Error(`Unknown mta-stats job ${job.name}`);
  }
}

export function createMtaStatsWorker(): Worker<MtaStatsJobData> {
  const worker = new Worker<MtaStatsJobData>(mtaStatsQueue.name, process, {
    connection: mtaStatsQueue.opts.connection,
    concurrency: 1,
  });
  worker.on('failed', (job, error) => signale.error(`[MTA-STATS] ${job?.name} ${job?.id} failed:`, error));
  worker.on('error', error => signale.error('[MTA-STATS] Worker error:', error));
  return worker;
}
