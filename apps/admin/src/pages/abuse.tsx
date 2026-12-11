import {Badge, Button} from '@plunk/ui';
import type {AdminAbuseItem, AdminAbuseQueue} from '@plunk/types';
import Link from 'next/link';
import {useState} from 'react';
import {toast} from 'sonner';

import {NoteDialog} from '../components/NoteDialog';
import {DataState, HealthBadge, PageHeader, Section, StatusBadge} from '../components/ui';
import {api} from '../lib/api';
import {useApi} from '../lib/hooks';

function Item({item, onResolve}: {item: AdminAbuseItem; onResolve: (i: AdminAbuseItem, a: 'keep_disabled' | 're_enable') => void}) {
  const p = item.project;
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link href={`/customers/${p.id}`} className="font-medium hover:underline">
            {p.name}
          </Link>
          <StatusBadge disabled={p.disabled} reason={p.disabledReason} />
          <HealthBadge health={p.last7d.health} />
          <Badge variant="neutral">{p.owner?.email ?? 'no owner'}</Badge>
        </div>
        {p.disabled && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => onResolve(item, 'keep_disabled')}>
              Keep disabled
            </Button>
            <Button size="sm" onClick={() => onResolve(item, 're_enable')}>
              Re-enable
            </Button>
          </div>
        )}
      </div>
      {item.evidence.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-neutral-700">
          {item.evidence.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
      {item.sampleSubjects.length > 0 && (
        <div className="mt-2 text-xs text-neutral-500">
          Sample subjects: {item.sampleSubjects.map(s => `“${s}”`).join(', ')}
        </div>
      )}
    </div>
  );
}

export default function AbusePage() {
  const {data, error, isLoading, mutate} = useApi<AdminAbuseQueue>('/admin/abuse');
  const [target, setTarget] = useState<{item: AdminAbuseItem; action: 'keep_disabled' | 're_enable'} | null>(null);

  return (
    <>
      <PageHeader title="Abuse queue" description="Projects the platform disabled for reputation or phishing, and new accounts worth a look. Email bodies are never shown here." />
      <DataState isLoading={isLoading} error={error}>
        {data && (
          <>
            <Section title="Disabled by the platform, awaiting review">
              <DataState empty={data.disabled.length === 0} emptyTitle="Nothing to review">
                <div className="space-y-3">
                  {data.disabled.map(i => (
                    <Item key={i.project.id} item={i} onResolve={(item, action) => setTarget({item, action})} />
                  ))}
                </div>
              </DataState>
            </Section>
            <Section title="Watchlist">
              <DataState empty={data.watchlist.length === 0} emptyTitle="Nothing on the watchlist">
                <div className="space-y-3">
                  {data.watchlist.map(i => (
                    <Item key={i.project.id} item={i} onResolve={(item, action) => setTarget({item, action})} />
                  ))}
                </div>
              </DataState>
            </Section>
          </>
        )}
      </DataState>
      {target && (
        <NoteDialog
          open
          onOpenChange={o => !o && setTarget(null)}
          title={`${target.action === 're_enable' ? 'Re-enable' : 'Keep disabled'}: ${target.item.project.name}`}
          description={target.action === 're_enable' ? 'The project can send again.' : 'The project stays disabled; the decision is recorded.'}
          confirmLabel={target.action === 're_enable' ? 'Re-enable' : 'Keep disabled'}
          destructive={target.action === 'keep_disabled'}
          onSubmit={async note => {
            await api.post(`/admin/abuse/${target.item.project.id}/resolve`, {action: target.action, note});
            toast.success('Recorded');
            void mutate();
          }}
        />
      )}
    </>
  );
}
