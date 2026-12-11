import {Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Label} from '@plunk/ui';
import type {AdminProjectRow} from '@plunk/types';
import {useEffect, useState} from 'react';

import {ProjectsTable} from '../../components/ProjectsTable';
import {DataState, LoadMore, PageHeader} from '../../components/ui';
import {useCursorList} from '../../lib/hooks';

export default function CustomersPage() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [plan, setPlan] = useState('all');
  const [status, setStatus] = useState('all');
  const [flagged, setFlagged] = useState(false);
  const [noDomain, setNoDomain] = useState(false);
  const [newOnly, setNewOnly] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useCursorList<AdminProjectRow>('/admin/customers', {
    q: debounced || undefined,
    plan: plan === 'all' ? undefined : plan,
    status: status === 'all' ? undefined : status,
    flagged: flagged || undefined,
    noDomain: noDomain || undefined,
    newDays: newOnly ? 7 : undefined,
    limit: 50,
  });

  return (
    <>
      <PageHeader title="Customers" description="Every project with its owner, plan, status and 7 day deliverability." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input aria-label="Search" placeholder="Search project, owner email or domain" className="w-72" value={q} onChange={e => setQ(e.target.value)} />
        <Select value={plan} onValueChange={setPlan}>
          <SelectTrigger className="w-32" aria-label="Plan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All plans</SelectItem>
            <SelectItem value="FREE">Free</SelectItem>
            <SelectItem value="PAID">Paid</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-36" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="disabled">Disabled</SelectItem>
          </SelectContent>
        </Select>
        {(
          [
            ['Flagged', flagged, setFlagged],
            ['No verified domain', noDomain, setNoDomain],
            ['New (7 days)', newOnly, setNewOnly],
          ] as const
        ).map(([label, value, set]) => (
          <div key={label} className="flex items-center gap-2">
            <Switch id={`f-${label}`} checked={value} onCheckedChange={set} />
            <Label htmlFor={`f-${label}`} className="text-sm">
              {label}
            </Label>
          </div>
        ))}
      </div>
      <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle="No projects match">
        <ProjectsTable rows={list.items} />
        <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
      </DataState>
    </>
  );
}
