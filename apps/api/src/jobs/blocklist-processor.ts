/**
 * Background Job: blocklist checks. `check-all` (every 30 minutes) looks up every sending IP
 * and verified domain on the DNS blocklists in BlocklistService and stores the results.
 */

import {type Job, Worker} from 'bullmq';
import signale from 'signale';

import {BlocklistService} from '../services/BlocklistService.js';
import {blocklistQueue} from '../services/QueueService.js';

async function process(job: Job) {
  switch (job.name) {
    case 'check-all':
      return BlocklistService.runAll();
    default:
      throw new Error(`Unknown blocklist job ${job.name}`);
  }
}

export function createBlocklistWorker(): Worker {
  const worker = new Worker(blocklistQueue.name, process, {
    connection: blocklistQueue.opts.connection,
    concurrency: 1,
  });
  worker.on('failed', (job, error) => signale.error(`[BLOCKLIST] ${job?.name} ${job?.id} failed:`, error));
  worker.on('error', error => signale.error('[BLOCKLIST] Worker error:', error));
  return worker;
}
