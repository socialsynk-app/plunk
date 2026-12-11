import {Button, Input, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@plunk/ui';
import type {AdminAdminUser} from '@plunk/types';
import {AdminSchemas} from '@plunk/shared/admin-schemas';
import {useState, type FormEvent} from 'react';
import {toast} from 'sonner';

import {DataState, PageHeader} from '../components/ui';
import {api} from '../lib/api';
import {dateOnly} from '../lib/format';
import {useApi} from '../lib/hooks';

export default function AdminsPage() {
  const {data, error, isLoading, mutate} = useApi<AdminAdminUser[]>('/admin/admins');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const parsed = AdminSchemas.addAdmin.safeParse({email});
    if (!parsed.success) return toast.error('Enter a valid email');
    setBusy(true);
    try {
      await api.post('/admin/admins', parsed.data);
      toast.success('Admin added. They must already have an account.');
      setEmail('');
      void mutate();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: AdminAdminUser) {
    if (!window.confirm(`Remove admin access for ${a.email}?`)) return;
    try {
      await api.delete(`/admin/admins/${a.id}`);
      toast.success('Admin removed');
      void mutate();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <>
      <PageHeader title="Admins" description="Who can sign in to this portal. Each admin needs two-factor." />
      <form onSubmit={add} className="mb-6 flex items-end gap-2">
        <div>
          <Label htmlFor="new-admin" className="text-xs">Add admin by email</Label>
          <Input id="new-admin" type="email" required value={email} onChange={e => setEmail(e.target.value)} className="w-72" />
        </div>
        <Button type="submit" disabled={busy}>Add</Button>
      </form>
      <DataState isLoading={isLoading} error={error} empty={data?.length === 0}>
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Two-factor</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.map(a => (
                <TableRow key={a.id}>
                  <TableCell>{a.email}</TableCell>
                  <TableCell>{a.totpEnabled ? 'Enabled' : 'Not set up'}</TableCell>
                  <TableCell className="text-xs">{dateOnly(a.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="destructiveGhost" onClick={() => void remove(a)}>Remove</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DataState>
    </>
  );
}
