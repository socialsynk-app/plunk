/**
 * Background Job: alert evaluation. Runs every minute; each run compares the stored alert
 * events with the current numbers, so a repeat or overlap changes nothing.
 */

import {type Job, Worker} from 'bullmq';
import signale from 'signale';

import {AlertService} from '../services/AlertService.js';
import {alertsQueue} from '../services/QueueService.js';

async function process(job: Job) {
  if (job.name !== 'evaluate') throw new Error(`Unknown alerts job ${job.name}`);
  return AlertService.evaluateAll();
}

export function createAlertsWorker(): Worker {
  const worker = new Worker(alertsQueue.name, process, {connection: alertsQueue.opts.connection, concurrency: 1});
  worker.on('failed', (job, error) => signale.error(`[ALERTS] ${job?.name} ${job?.id} failed:`, error));
  worker.on('error', error => signale.error('[ALERTS] Worker error:', error));
  return worker;
}
