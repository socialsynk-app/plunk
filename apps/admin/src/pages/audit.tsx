import {Input, Label} from '@plunk/ui';
import type {AdminAuditEntry} from '@plunk/types';
import {useState} from 'react';

import {AuditList} from '../components/AuditList';
import {DataState, LoadMore, PageHeader} from '../components/ui';
import {useCursorList} from '../lib/hooks';

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const list = useCursorList<AdminAuditEntry>('/admin/audit', {action: action.trim() || undefined, actor: actor.trim() || undefined, limit: 50});

  return (
    <>
      <PageHeader title="Audit log" description="Every operator action and every automatic action the platform took on a project." />
      <div className="mb-4 flex flex-wrap gap-3">
        <div>
          <Label htmlFor="act" className="text-xs">Action</Label>
          <Input id="act" placeholder="e.g. project.disable" value={action} onChange={e => setAction(e.target.value)} className="w-56" />
        </div>
        <div>
          <Label htmlFor="actor" className="text-xs">Actor (user id or SYSTEM)</Label>
          <Input id="actor" value={actor} onChange={e => setActor(e.target.value)} className="w-56" />
        </div>
      </div>
      <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle="No entries">
        <AuditList rows={list.items} />
        <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
      </DataState>
    </>
  );
}
