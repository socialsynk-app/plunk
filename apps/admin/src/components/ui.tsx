import {Alert, AlertDescription, Badge, Button, Skeleton} from '@plunk/ui';
import type {DeliverabilityRates, DeliverabilityStats, HealthLevel} from '@plunk/types';
import {AlertTriangle, CheckCircle2, CircleHelp, Inbox, XOctagon} from 'lucide-react';
import type {ReactNode} from 'react';

import {num, pct} from '../lib/format';

export function PageHeader({title, description, actions}: {title: string; description?: string; actions?: ReactNode}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-neutral-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-neutral-500">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

const HEALTH: Record<HealthLevel, {label: string; variant: 'success' | 'warning' | 'destructive' | 'neutral'; icon: typeof CheckCircle2}> = {
  ok: {label: 'OK', variant: 'success', icon: CheckCircle2},
  warn: {label: 'Warning', variant: 'warning', icon: AlertTriangle},
  critical: {label: 'Critical', variant: 'destructive', icon: XOctagon},
  unknown: {label: 'Low volume', variant: 'neutral', icon: CircleHelp},
};

/** Icon and text carry the state, so it never depends on colour alone. */
export function HealthBadge({health}: {health: HealthLevel}) {
  const h = HEALTH[health];
  const Icon = h.icon;
  return (
    <Badge variant={h.variant} className="gap-1 whitespace-nowrap">
      <Icon className="h-3 w-3" aria-hidden />
      {h.label}
    </Badge>
  );
}

export function StatusBadge({disabled, reason}: {disabled: boolean; reason?: string | null}) {
  return disabled ? (
    <Badge variant="destructive" title={reason ?? undefined}>
      Disabled{reason ? ` · ${reason.toLowerCase().replace(/_/g, ' ')}` : ''}
    </Badge>
  ) : (
    <Badge variant="success">Active</Badge>
  );
}

export function Stat({label, value, hint}: {label: string; value: ReactNode; hint?: ReactNode}) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}

/** Headline numbers for a DeliverabilityStats block. */
export function StatsStrip({stats}: {stats: DeliverabilityStats}) {
  const {counts: c, rates: r} = stats;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
      <Stat label="Sent" value={num(c.injected || r.final + c.softBounces)} />
      <Stat label="Delivered" value={num(c.delivered)} hint={`Delivery ${pct(r.deliveryRate)}`} />
      <Stat label="Hard bounces" value={num(c.hardBounces)} hint={pct(r.hardBounceRate)} />
      <Stat label="Soft (deferred)" value={num(c.softBounces)} hint={pct(r.softBounceRate)} />
      <Stat label="Policy blocks" value={num(c.policyBlocks)} hint={pct(r.policyBlockRate)} />
      <Stat label="Complaints" value={num(c.complaints)} hint={pct(r.complaintRate)} />
      <Stat label="Opens" value={num(c.opens)} hint={pct(r.openRate)} />
      <Stat label="Clicks" value={num(c.clicks)} hint={pct(r.clickRate)} />
      <Stat label="Unsubscribes" value={num(c.unsubscribes)} />
      <div className="flex items-center rounded-lg border border-neutral-200 bg-white p-4">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">Health</div>
          <div className="mt-2">
            <HealthBadge health={stats.health} />
          </div>
        </div>
      </div>
    </div>
  );
}

export const RateText = ({rates, k}: {rates: DeliverabilityRates; k: keyof Omit<DeliverabilityRates, 'final'>}) => (
  <>{pct(rates[k])}</>
);

/** Loading, error and empty states in one place. */
export function DataState({
  isLoading,
  error,
  empty,
  emptyTitle = 'Nothing here yet',
  children,
}: {
  isLoading?: boolean;
  error?: Error | null;
  empty?: boolean;
  emptyTitle?: string;
  children: ReactNode;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </div>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  if (empty) {
    return (
      <div className="flex flex-col items-center py-12 text-center text-sm text-neutral-500">
        <Inbox className="mb-2 h-6 w-6 text-neutral-400" aria-hidden />
        {emptyTitle}
      </div>
    );
  }
  return <>{children}</>;
}

export function LoadMore({hasMore, loading, onClick}: {hasMore: boolean; loading: boolean; onClick: () => void}) {
  if (!hasMore) return null;
  return (
    <div className="mt-3 flex justify-center">
      <Button variant="outline" size="sm" onClick={onClick} disabled={loading}>
        {loading ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  );
}

export function Section({title, children, actions}: {title: string; children: ReactNode; actions?: ReactNode}) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
