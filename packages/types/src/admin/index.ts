/**
 * Admin portal API contract. Every `/admin/*` response is `{success: true, data: <type below>}`.
 * Dates are ISO strings. Money is integer minor units (cents). Rates are percentages 0-100, or
 * null when the denominator is zero. Admin responses never contain `Email.body`.
 */

export type AdminProjectPlan = 'FREE' | 'PAID';
export type AdminInvoiceStatus = 'DRAFT' | 'SENT' | 'PAID' | 'VOID';
export type AdminDisabledReason =
  | 'PAYMENT_FAILED'
  | 'EMAIL_REPUTATION'
  | 'PHISHING_DETECTED'
  | 'CARD_VERIFICATION_FAILED'
  | 'CARD_VERIFICATION_REQUIRED'
  | 'MANUAL';
export type AdminMtaEventKind = 'DELIVERED' | 'HARD' | 'SOFT' | 'POLICY' | 'QUOTA' | 'COMPLAINT' | 'OTHER';

export interface AdminPage<T> {
  items: T[];
  /** Pass back as `?cursor=` for the next page; null when finished. */
  nextCursor: string | null;
}

// ---------------------------------------------------------------- session

export interface AdminMe {
  id: string;
  email: string;
  isAdmin: boolean;
  /** An admin with 2FA enrolled. */
  totpEnabled: boolean;
  /** ADMIN_REQUIRE_2FA is on. */
  twoFactorRequired: boolean;
  /** This browser session passed the TOTP step (always true when 2FA is not required). */
  sessionVerified: boolean;
}

export interface AdminTotpSetup {
  secret: string;
  otpauthUrl: string;
}

// ---------------------------------------------------------------- deliverability

export interface DeliverabilityCounts {
  injected: number;
  delivered: number;
  hardBounces: number;
  softBounces: number;
  policyBlocks: number;
  complaints: number;
  unsubscribes: number;
  opens: number;
  clicks: number;
}

/**
 * final = delivered + hardBounces + policyBlocks (messages with a final outcome)
 * deliveryRate = delivered/final, hardBounceRate = hardBounces/final, policyBlockRate = policyBlocks/final
 * softBounceRate = softBounces/(final+softBounces) (share of attempts that were deferred)
 * complaintRate, openRate, clickRate = x/delivered
 */
export interface DeliverabilityRates {
  final: number;
  deliveryRate: number | null;
  hardBounceRate: number | null;
  softBounceRate: number | null;
  policyBlockRate: number | null;
  complaintRate: number | null;
  openRate: number | null;
  clickRate: number | null;
}

/** unknown: fewer than 100 final outcomes. critical: bounce (hard+policy) >2% or complaints >0.1%. warn: above half of those. */
export type HealthLevel = 'ok' | 'warn' | 'critical' | 'unknown';

export interface DeliverabilityStats {
  counts: DeliverabilityCounts;
  rates: DeliverabilityRates;
  health: HealthLevel;
}

export interface DeliverabilityRow extends DeliverabilityStats {
  key: string;
  label: string;
  /** Extra descriptive fields per dimension (pool for an ip, projectName for a domain, ...). */
  meta?: Record<string, string | number | boolean | null>;
}

export interface DeliverabilitySeriesPoint {
  /** YYYY-MM-DD */
  day: string;
  counts: DeliverabilityCounts;
}

export type DeliverabilityDimension = 'global' | 'ip' | 'pool' | 'domain' | 'project' | 'provider';

/** Query params shared by every /admin/deliverability/* endpoint. */
export interface DeliverabilityQuery {
  /** YYYY-MM-DD, inclusive. Default: 7 days ago. */
  from?: string;
  /** YYYY-MM-DD, inclusive. Default: today. */
  to?: string;
  projectId?: string;
  /** Sending domain. */
  domain?: string;
  /** Egress source (IP name). */
  ip?: string;
  pool?: string;
  /** Recipient provider domain, for example gmail.com. */
  provider?: string;
}

/** GET /admin/deliverability/summary */
export interface DeliverabilitySummary {
  totals: DeliverabilityStats;
  series: DeliverabilitySeriesPoint[];
  providers: DeliverabilityRow[];
  /** When the rollup last refreshed. */
  refreshedAt: string | null;
}

/** GET /admin/deliverability/groups?dimension=ip|pool|domain|project|provider */
export interface DeliverabilityGroups {
  dimension: DeliverabilityDimension;
  rows: DeliverabilityRow[];
}

/** GET /admin/deliverability/series?dimension=&key= */
export interface DeliverabilitySeries {
  dimension: DeliverabilityDimension;
  key: string | null;
  points: DeliverabilitySeriesPoint[];
}

export interface AdminFailureRow {
  id: string;
  occurredAt: string;
  kind: AdminMtaEventKind;
  type: string;
  recipientDomain: string | null;
  fromDomain: string | null;
  smtpCode: number | null;
  enhancedCode: string | null;
  classification: string | null;
  response: string | null;
  ip: string | null;
  pool: string | null;
  projectId: string | null;
  projectName: string | null;
}

/** GET /admin/deliverability/failures?kind=&cursor= */
export type AdminFailuresPage = AdminPage<AdminFailureRow>;

export interface AdminFailureReason {
  /** enhancedCode, else smtpCode, else classification. */
  code: string;
  sample: string | null;
  count: number;
  providers: string[];
}

/** GET /admin/deliverability/reasons */
export interface AdminFailureReasons {
  rows: AdminFailureReason[];
}

export interface AdminReputationNote {
  id: string;
  subjectType: 'domain' | 'ip';
  subject: string;
  source: 'postmaster' | 'snds' | 'blocklist' | 'other';
  rating: string | null;
  spamRate: number | null;
  note: string | null;
  observedOn: string;
  createdAt: string;
}

// ---------------------------------------------------------------- customers & domains

export interface AdminProjectRow {
  id: string;
  name: string;
  plan: AdminProjectPlan;
  disabled: boolean;
  disabledReason: AdminDisabledReason | null;
  owner: {id: string; email: string} | null;
  memberCount: number;
  domainCount: number;
  verifiedDomainCount: number;
  emailsThisMonth: number;
  /** Last 7 days from the rollup. */
  last7d: DeliverabilityStats;
  createdAt: string;
}

export interface AdminMember {
  userId: string;
  email: string;
  role: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface AdminDomainRow {
  id: string;
  domain: string;
  projectId: string;
  projectName: string;
  verified: boolean;
  disabled: boolean;
  disabledReason: string | null;
  disabledAt: string | null;
  createdAt: string;
  last7d: DeliverabilityStats;
}

export interface AdminProjectDetail {
  project: AdminProjectRow;
  members: AdminMember[];
  usage: {
    thisMonth: {total: number; transactional: number; campaign: number; workflow: number; inbound: number};
    /** 3,000 on the free tier, null when paid. */
    freeLimit: number | null;
    limits: {workflows: number | null; campaigns: number | null; transactional: number | null; inbound: number | null};
  };
  domains: AdminDomainRow[];
  rates: {last24h: DeliverabilityStats; last7d: DeliverabilityStats; last30d: DeliverabilityStats};
  hasSubscription: boolean;
}

/** GET /admin/customers query. */
export interface AdminCustomersQuery {
  q?: string;
  plan?: AdminProjectPlan;
  status?: 'active' | 'disabled';
  /** Only projects whose 7 day health is warn or critical. */
  flagged?: boolean;
  /** Only projects with no verified domain. */
  noDomain?: boolean;
  /** Created in the last N days. */
  newDays?: number;
  cursor?: string;
  limit?: number;
}

export interface AdminAuditEntry {
  id: string;
  createdAt: string;
  actorType: 'USER' | 'SYSTEM';
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  projectId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  ip: string | null;
}

export interface AdminAbuseItem {
  project: AdminProjectRow;
  reason: AdminDisabledReason | null;
  /** Human readable evidence lines (rates, sample subjects, detection detail). */
  evidence: string[];
  sampleSubjects: string[];
}

/** GET /admin/abuse */
export interface AdminAbuseQueue {
  /** Disabled by the platform (EMAIL_REPUTATION, PHISHING_DETECTED), awaiting review. */
  disabled: AdminAbuseItem[];
  /** Newest projects with sends and no verified domain, or already flagged. */
  watchlist: AdminAbuseItem[];
}

// ---------------------------------------------------------------- overview & system

/** GET /admin/overview */
export interface AdminOverview {
  generatedAt: string;
  last24h: DeliverabilityStats;
  last7d: DeliverabilityStats;
  counts: {
    customers: number;
    projects: number;
    projectsDisabled: number;
    paidProjects: number;
    domainsUnverified: number;
    domainsDisabled: number;
    invoicesDraft: number;
    invoicesOverdue: number;
  };
  autoDisabled24h: AdminAuditEntry[];
  /** Worst projects by 7 day health. */
  flagged: AdminProjectRow[];
  mta: {reachable: boolean; suspensions: number | null} | null;
}

export interface AdminAdminUser {
  id: string;
  email: string;
  totpEnabled: boolean;
  createdAt: string;
}

export interface AdminQueueStat {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

/** GET /admin/system/health */
export interface AdminSystemHealth {
  generatedAt: string;
  uptimeSeconds: number;
  database: {ok: boolean; latencyMs: number | null};
  redis: {ok: boolean; latencyMs: number | null};
  queues: AdminQueueStat[];
  mta: {reachable: boolean; error: string | null};
  env: {billingMode: 'stripe' | 'manual' | 'off'; mailTransport: string};
}

// ---------------------------------------------------------------- billing

export interface AdminInvoiceLine {
  description: string;
  quantity: number;
  unitAmountCents: number;
  amountCents: number;
}

export interface AdminInvoiceBillTo {
  name: string;
  email: string;
  address?: string | null;
}

export interface AdminInvoice {
  id: string;
  number: string;
  projectId: string | null;
  projectName: string;
  billTo: AdminInvoiceBillTo;
  periodStart: string;
  periodEnd: string;
  status: AdminInvoiceStatus;
  lines: AdminInvoiceLine[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  issuedAt: string | null;
  dueAt: string | null;
  sentAt: string | null;
  paidAt: string | null;
  paymentRef: string | null;
  notes: string | null;
  /** SENT and past dueAt. */
  overdue: boolean;
  createdAt: string;
}

/** POST /admin/invoices/generate */
export interface AdminInvoiceGenerateResult {
  created: AdminInvoice[];
  skipped: {projectId: string; projectName: string; reason: string}[];
}

/** GET /admin/billing/summary */
export interface AdminBillingSummary {
  billingMode: 'stripe' | 'manual' | 'off';
  month: string;
  currency: string;
  pricePer1000Cents: number;
  paidProjects: number;
  collectedCents: number;
  outstandingCents: number;
  draftCount: number;
  sentCount: number;
  overdue: AdminInvoice[];
}

// ---------------------------------------------------------------- MTA

export interface AdminMtaIp {
  name: string;
  stream: string | null;
  pool: string | null;
  status: string | null;
  address: string | null;
  ehlo: string | null;
  warmupDay: number | null;
  dailyCap: number | null;
  sentToday: number | null;
  suspended: boolean;
}

export interface AdminMtaSuspension {
  id: string;
  scope: string;
  reason: string;
  expires: string | null;
}

export interface AdminMtaQueue {
  provider: string;
  queued: number;
  deferred: number;
}

/** GET /admin/mta/state. When unreachable, arrays are empty and `error` is set. */
export interface AdminMtaState {
  reachable: boolean;
  error: string | null;
  ips: AdminMtaIp[];
  suspensions: AdminMtaSuspension[];
  queues: AdminMtaQueue[];
}

// ================================================================ Tatami-style monitoring

export type ProviderGroupKey = 'gmail' | 'yahoo' | 'microsoft' | 'apple' | 'aol' | 'other';

// ---------------------------------------------------------------- alerts

export type AlertSeverityKey = 'WARNING' | 'CRITICAL';
export type AlertStatusKey = 'FIRING' | 'RESOLVED';
export type AlertScope = 'global' | 'project' | 'domain' | 'ip' | 'pool' | 'provider';

/**
 * rate metrics are percentages over the rule window; counts are numbers.
 * hard_bounce_rate: hardBounces/final. policy_block_rate: policyBlocks/final. bounce_rate: (hard+policy)/final.
 * deferral_rate: soft/(final+soft). complaint_rate: complaints/delivered. delivery_rate: delivered/final (use operator lt).
 * deferral_spike: deferrals in the window as a multiple of the previous equal window (needs minSample deferrals).
 * volume_drop: sends in the window as a percent of the previous equal window (operator lt).
 * blocklisted: subject is on a blocklist (scope ip or domain; value 1 when listed).
 */
export type AlertMetric =
  | 'hard_bounce_rate'
  | 'policy_block_rate'
  | 'bounce_rate'
  | 'deferral_rate'
  | 'complaint_rate'
  | 'delivery_rate'
  | 'deferral_spike'
  | 'volume_drop'
  | 'blocklisted';

export interface AdminAlertRule {
  id: string;
  key: string | null;
  name: string;
  enabled: boolean;
  builtIn: boolean;
  scope: AlertScope;
  metric: AlertMetric;
  providerGroup: ProviderGroupKey | null;
  operator: 'gt' | 'lt';
  threshold: number;
  windowMinutes: number;
  minSample: number;
  severity: AlertSeverityKey;
  cooldownMinutes: number;
  channelIds: string[];
  /** Currently firing events for this rule. */
  firing: number;
}

export interface AdminAlertChannel {
  id: string;
  type: 'SLACK' | 'DISCORD' | 'EMAIL' | 'WEBHOOK';
  name: string;
  /** Masked: scheme and host only, or the email with the local part shortened. Never the full secret URL. */
  targetMasked: string;
  enabled: boolean;
}

export interface AdminAlertEvent {
  id: string;
  ruleId: string;
  ruleName: string;
  status: AlertStatusKey;
  severity: AlertSeverityKey;
  subjectType: AlertScope;
  subjectKey: string;
  subjectLabel: string;
  projectId: string | null;
  projectName: string | null;
  metric: AlertMetric;
  metricValue: number;
  threshold: number;
  message: string;
  details: {
    sample?: number;
    providerGroup?: ProviderGroupKey | null;
    topReasons?: {code: string; count: number; explanation: string | null}[];
    likelyCause?: string | null;
    nextStep?: string | null;
  } | null;
  firedAt: string;
  resolvedAt: string | null;
  mutedUntil: string | null;
  acknowledgedAt: string | null;
}

/** GET /admin/alerts/summary */
export interface AdminAlertSummary {
  firing: number;
  critical: number;
  warning: number;
  resolved24h: number;
  /** Newest firing events, critical first. */
  recent: AdminAlertEvent[];
}

// ---------------------------------------------------------------- reputation & blocklists

export interface AdminBlocklistResult {
  list: string;
  listed: boolean;
  response: string | null;
  /** Set when the list could not answer (for example a public-resolver block). Not the same as clean. */
  error: string | null;
  checkedAt: string;
}

export interface AdminReputationRow {
  subjectType: 'ip' | 'domain';
  subject: string;
  /** Owning pool, for an IP. */
  pool: string | null;
  /** Owning project, for a domain. */
  projectId: string | null;
  projectName: string | null;
  /** Delivery stats per mailbox provider group over the last 7 days. */
  providers: Partial<Record<ProviderGroupKey, DeliverabilityStats>>;
  overall: DeliverabilityStats;
  /** Daily delivery rate (percent) for the last 7 days, oldest first, null where no data. */
  trend: (number | null)[];
  blocklists: {listed: number; checked: number; errors: number; results: AdminBlocklistResult[]};
  /** Latest manually entered readings (Postmaster Tools, SNDS). */
  notes: AdminReputationNote[];
  checkedAt: string | null;
}

/** GET /admin/reputation?type=ip|domain */
export interface AdminReputationTable {
  rows: AdminReputationRow[];
  /** Blocklist check job last completed. */
  blocklistsCheckedAt: string | null;
}

/** GET /admin/deliverability/matrix: rows are customers (or domains), columns provider groups. */
export interface AdminProviderMatrix {
  rowDimension: 'project' | 'domain';
  columns: ProviderGroupKey[];
  rows: {
    key: string;
    label: string;
    overall: DeliverabilityStats;
    cells: Partial<Record<ProviderGroupKey, DeliverabilityStats>>;
  }[];
}

/** An explained bounce or deferral code. */
export interface AdminBounceExplanation {
  code: string;
  provider: ProviderGroupKey | null;
  title: string;
  explanation: string;
  likelyCause: string;
  fix: string;
  severity: 'info' | 'warn' | 'critical';
}

/** GET /admin/deliverability/explain?code=&response=&provider= */
export interface AdminExplainResult {
  matched: AdminBounceExplanation | null;
}

// ---------------------------------------------------------------- shared reports

export interface AdminSharedReport {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  days: number;
  /** Full public URL, shown once at creation and on the list. */
  url: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  lastViewedAt: string | null;
  views: number;
}

/** GET /public/reports/:token. No auth; the token is the credential. Contains one project only. */
export interface PublicSharedReport {
  name: string;
  projectName: string;
  generatedAt: string;
  from: string;
  to: string;
  totals: DeliverabilityStats;
  series: DeliverabilitySeriesPoint[];
  providers: DeliverabilityRow[];
  domains: DeliverabilityRow[];
  topReasons: {code: string; count: number; explanation: string | null; fix: string | null}[];
}

// ---------------------------------------------------------------- ask

/** POST /admin/ask {question}. Needs ANTHROPIC_API_KEY. */
export interface AdminAskAnswer {
  answer: string;
  /** The queries the assistant ran, so every number can be checked. */
  sources: {tool: string; input: Record<string, unknown>}[];
}
