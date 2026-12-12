import {cn} from '@plunk/ui';
import {
  Activity,
  AlertOctagon,
  BellRing,
  Banknote,
  Globe,
  LayoutDashboard,
  LogOut,
  Mail,
  ScrollText,
  Server,
  ShieldCheck,
  Radar,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import {useRouter} from 'next/router';
import {useState, type ReactNode} from 'react';

import type {AdminAlertSummary} from '@plunk/types';

import {useApi} from '../lib/hooks';
import {AskButton, AskDrawer} from './AskDrawer';

import {signOut} from './AuthGate';

const NAV = [
  {href: '/', label: 'Overview', icon: LayoutDashboard},
  {href: '/customers', label: 'Customers', icon: Users},
  {href: '/domains', label: 'Domains', icon: Globe},
  {href: '/alerts', label: 'Alerts', icon: BellRing},
  {href: '/reputation', label: 'Reputation', icon: Radar},
  {href: '/deliverability', label: 'Deliverability', icon: Activity},
  {href: '/abuse', label: 'Abuse queue', icon: AlertOctagon},
  {href: '/billing', label: 'Billing', icon: Banknote},
  {href: '/mta', label: 'Mail server', icon: Server},
  {href: '/audit', label: 'Audit log', icon: ScrollText},
  {href: '/admins', label: 'Admins', icon: ShieldCheck},
];

export function Layout({email, children}: {email: string; children: ReactNode}) {
  const {pathname} = useRouter();
  const [askOpen, setAskOpen] = useState(false);
  const alerts = useApi<AdminAlertSummary>('/admin/alerts/summary', undefined, {refreshInterval: 60_000, shouldRetryOnError: false});
  const firing = alerts.data?.firing ?? 0;
  const active = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-neutral-200 bg-white">
        <div className="flex items-center gap-2 px-4 py-4">
          <Mail className="h-5 w-5" aria-hidden />
          <span className="text-sm font-semibold">Emailmile admin</span>
        </div>
        <nav aria-label="Admin" className="flex-1 space-y-0.5 overflow-y-auto px-2">
          {NAV.map(({href, label, icon: Icon}) => (
            <Link
              key={href}
              href={href}
              aria-current={active(href) ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm',
                active(href) ? 'bg-neutral-100 font-medium text-neutral-900' : 'text-neutral-600 hover:bg-neutral-50',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
              {href === '/alerts' && firing > 0 && (
                <span className={cn('ml-auto rounded-full px-1.5 text-xs font-semibold tabular-nums', (alerts.data?.critical ?? 0) > 0 ? 'bg-red-600 text-white' : 'bg-amber-500 text-white')}>
                  {firing}
                  <span className="sr-only"> alerts firing</span>
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="px-2 pb-2">
          <AskButton onClick={() => setAskOpen(true)} />
        </div>
        <div className="border-t border-neutral-200 p-3 text-xs text-neutral-500">
          <div className="mb-2 truncate" title={email}>
            {email}
          </div>
          <button type="button" onClick={() => void signOut()} className="flex items-center gap-1.5 text-neutral-700 hover:underline">
            <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">{children}</main>
      <AskDrawer open={askOpen} onOpenChange={setAskOpen} />
    </div>
  );
}
