import {Badge, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@plunk/ui';
import type {AdminAlertEvent, AlertSeverityKey} from '@plunk/types';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import Link from 'next/link';
import {useState} from 'react';
import {toast} from 'sonner';

import {ExplainPanel} from '../Explain';
import {DataState, LoadMore} from '../ui';
import {api} from '../../lib/api';
import {dateTime} from '../../lib/format';
import {useCursorList} from '../../lib/hooks';

dayjs.extend(relativeTime);

export function SeverityBadge({severity}: {severity: AlertSeverityKey}) {
  return <Badge variant={severity === 'CRITICAL' ? 'destructive' : 'warning'}>{severity === 'CRITICAL' ? 'Critical' : 'Warning'}</Badge>;
}

export function SubjectLink({e}: {e: AdminAlertEvent}) {
  if (e.projectId) return <Link href={`/customers/${e.projectId}`} className="font-medium hover:underline">{e.subjectLabel}</Link>;
  if (e.subjectType === 'domain') return <Link href="/domains" className="font-medium hover:underline">{e.subjectLabel}</Link>;
  if (e.subjectType === 'ip') return <Link href="/mta" className="font-medium hover:underline">{e.subjectLabel}</Link>;
  return <span className="font-medium">{e.subjectLabel}</span>;
}

export function EventCard({e, onChanged}: {e: AdminAlertEvent; onChanged: () => void}) {
  const [busy, setBusy] = useState(false);
  const muted = e.mutedUntil && dayjs(e.mutedUntil).isAfter(dayjs());
  const act = async (path: string, body: object, msg: string) => {
    setBusy(true);
    try {
      await api.post(`/admin/alerts/events/${e.id}/${path}`, body);
      toast.success(msg);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const top = e.details?.topReasons?.[0];
  return (
    <li className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={e.severity} />
        <Badge variant={e.status === 'FIRING' ? 'destructive' : 'neutral'}>{e.status === 'FIRING' ? 'Firing' : 'Resolved'}</Badge>
        {muted && <Badge variant="neutral">Muted until {dateTime(e.mutedUntil)}</Badge>}
        {e.acknowledgedAt && <Badge variant="neutral">Acknowledged</Badge>}
        <span className="text-sm text-neutral-500">{e.ruleName}</span>
        <span className="ml-auto text-xs text-neutral-500" title={dateTime(e.firedAt)}>
          fired {dayjs(e.firedAt).fromNow()}
          {e.resolvedAt ? ` · resolved ${dayjs(e.resolvedAt).fromNow()}` : ''}
        </span>
      </div>
      <p className="mt-2 text-sm">
        <SubjectLink e={e} /> <span className="text-neutral-700">— {e.message}</span>
      </p>
      {(e.details?.likelyCause || e.details?.nextStep) && (
        <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
          {e.details?.likelyCause && (
            <>
              <dt className="font-medium text-neutral-700">Likely cause</dt>
              <dd>{e.details.likelyCause}</dd>
            </>
          )}
          {e.details?.nextStep && (
            <>
              <dt className="font-medium text-neutral-700">Next step</dt>
              <dd>{e.details.nextStep}</dd>
            </>
          )}
        </dl>
      )}
      {e.details?.topReasons && e.details.topReasons.length > 0 && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-neutral-600">Top reasons ({e.details.topReasons.length})</summary>
          <ul className="mt-1 space-y-1">
            {e.details.topReasons.map(r => (
              <li key={r.code}>
                <span className="font-mono">{r.code}</span> × {r.count}
                {r.explanation ? <span className="text-neutral-600"> — {r.explanation}</span> : null}
              </li>
            ))}
          </ul>
          {top && !top.explanation && <ExplainPanel code={top.code} provider={e.details.providerGroup} />}
        </details>
      )}
      {e.status === 'FIRING' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!e.acknowledgedAt && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('ack', {}, 'Acknowledged')}>
              Acknowledge
            </Button>
          )}
          {muted ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('unmute', {}, 'Unmuted')}>
              Unmute
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('mute', {minutes: 60}, 'Muted for 1 hour')}>
                Mute 1h
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('mute', {minutes: 1440}, 'Muted for 24 hours')}>
                Mute 24h
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function EventsList({projectId, defaultStatus = 'FIRING', compact = false}: {projectId?: string; defaultStatus?: 'FIRING' | 'RESOLVED' | 'all'; compact?: boolean}) {
  const [status, setStatus] = useState<'FIRING' | 'RESOLVED' | 'all'>(defaultStatus);
  const [severity, setSeverity] = useState<'all' | AlertSeverityKey>('all');
  const list = useCursorList<AdminAlertEvent>('/admin/alerts/events', {
    status: status === 'all' ? undefined : status,
    severity: severity === 'all' ? undefined : severity,
    projectId,
    limit: compact ? 10 : 50,
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Select value={status} onValueChange={v => setStatus(v as typeof status)}>
          <SelectTrigger className="h-8 w-40" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="FIRING">Firing</SelectItem>
            <SelectItem value="RESOLVED">Resolved</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
        <Select value={severity} onValueChange={v => setSeverity(v as typeof severity)}>
          <SelectTrigger className="h-8 w-40" aria-label="Severity">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any severity</SelectItem>
            <SelectItem value="CRITICAL">Critical</SelectItem>
            <SelectItem value="WARNING">Warning</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle={status === 'FIRING' ? 'No alerts are firing' : 'No alerts'}>
        <ul className="space-y-3" aria-live="polite">
          {list.items.map(e => (
            <EventCard key={e.id} e={e} onChanged={() => void list.reload()} />
          ))}
        </ul>
        <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
      </DataState>
    </div>
  );
}
