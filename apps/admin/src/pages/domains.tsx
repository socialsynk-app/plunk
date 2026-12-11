import {Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@plunk/ui';
import type {AdminDomainRow} from '@plunk/types';
import {useEffect, useState} from 'react';

import {DomainsTable} from '../components/DomainsTable';
import {DataState, LoadMore, PageHeader} from '../components/ui';
import {useCursorList} from '../lib/hooks';

export default function DomainsPage() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [verified, setVerified] = useState('all');
  const [disabled, setDisabled] = useState('all');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useCursorList<AdminDomainRow>('/admin/domains', {
    q: debounced || undefined,
    verified: verified === 'all' ? undefined : verified === 'yes',
    disabled: disabled === 'all' ? undefined : disabled === 'yes',
    limit: 50,
  });

  return (
    <>
      <PageHeader title="Domains" description="Every sending domain with its verification state and 7 day deliverability." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input aria-label="Search domains" placeholder="Search domain or project" className="w-72" value={q} onChange={e => setQ(e.target.value)} />
        <div>
          <Label className="text-xs" htmlFor="verified">Verification</Label>
          <Select value={verified} onValueChange={setVerified}>
            <SelectTrigger id="verified" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="yes">Verified</SelectItem>
              <SelectItem value="no">Not verified</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs" htmlFor="disabled">Status</Label>
          <Select value={disabled} onValueChange={setDisabled}>
            <SelectTrigger id="disabled" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="no">Active</SelectItem>
              <SelectItem value="yes">Disabled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <DataState isLoading={list.isLoading} error={list.error} empty={list.items.length === 0} emptyTitle="No domains match">
        <DomainsTable rows={list.items} onChanged={() => void list.reload()} />
        <LoadMore hasMore={list.hasMore} loading={list.isLoadingMore} onClick={() => void list.loadMore()} />
      </DataState>
    </>
  );
}
