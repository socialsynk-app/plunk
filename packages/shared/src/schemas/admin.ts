import {z} from 'zod';

const note = z.string().trim().min(3, 'A note of at least 3 characters is required').max(500);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const limit = z.coerce.number().int().min(1).max(200).default(50);
const bool = z.enum(['true', 'false']).transform(v => v === 'true');

const lineSchema = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: z.number().min(0),
  unitAmountCents: z.number().int(),
  amountCents: z.number().int(),
});

/** Request schemas for `/admin/*`. Response types live in `@plunk/types` (admin). */
export const AdminSchemas = {
  totpCode: z.object({code: z.string().regex(/^\d{6}$/, 'Enter the 6 digit code')}),

  customersQuery: z.object({
    q: z.string().trim().max(200).optional(),
    plan: z.enum(['FREE', 'PAID']).optional(),
    status: z.enum(['active', 'disabled']).optional(),
    flagged: bool.optional(),
    noDomain: bool.optional(),
    newDays: z.coerce.number().int().min(1).max(365).optional(),
    cursor: z.string().optional(),
    limit,
  }),

  disableProject: z.object({
    reason: z
      .enum(['PAYMENT_FAILED', 'EMAIL_REPUTATION', 'PHISHING_DETECTED', 'MANUAL'])
      .default('MANUAL'),
    note,
  }),
  enableProject: z.object({note}),
  setPlan: z.object({
    plan: z.enum(['FREE', 'PAID']),
    note,
  }),
  setLimits: z.object({
    workflows: z.number().int().min(0).nullable().optional(),
    campaigns: z.number().int().min(0).nullable().optional(),
    transactional: z.number().int().min(0).nullable().optional(),
    inbound: z.number().int().min(0).nullable().optional(),
    note,
  }),
  suppress: z.object({
    email: z.string().email(),
    suppress: z.boolean(),
    note,
  }),

  domainsQuery: z.object({
    q: z.string().trim().max(200).optional(),
    verified: bool.optional(),
    disabled: bool.optional(),
    projectId: z.string().optional(),
    cursor: z.string().optional(),
    limit,
  }),
  domainAction: z.object({note}),

  abuseResolve: z.object({
    action: z.enum(['keep_disabled', 're_enable']),
    note,
  }),

  auditQuery: z.object({
    actor: z.string().optional(),
    action: z.string().optional(),
    targetType: z.string().optional(),
    projectId: z.string().optional(),
    cursor: z.string().optional(),
    limit,
  }),
  addAdmin: z.object({email: z.string().email()}),

  deliverabilityQuery: z.object({
    from: day.optional(),
    to: day.optional(),
    projectId: z.string().optional(),
    domain: z.string().trim().toLowerCase().optional(),
    ip: z.string().optional(),
    pool: z.string().optional(),
    provider: z.string().trim().toLowerCase().optional(),
  }),
  deliverabilityGroups: z.object({
    dimension: z.enum(['ip', 'pool', 'domain', 'project', 'provider']),
  }),
  deliverabilitySeries: z.object({
    dimension: z.enum(['global', 'ip', 'pool', 'domain', 'project', 'provider']).default('global'),
    key: z.string().optional(),
  }),
  failuresQuery: z.object({
    kind: z.enum(['HARD', 'SOFT', 'POLICY', 'QUOTA', 'COMPLAINT']).optional(),
    cursor: z.string().optional(),
    limit,
  }),
  reputationNote: z.object({
    subjectType: z.enum(['domain', 'ip']),
    subject: z.string().trim().min(1).max(255),
    source: z.enum(['postmaster', 'snds', 'blocklist', 'other']),
    rating: z.string().trim().max(50).optional(),
    spamRate: z.number().min(0).max(100).optional(),
    note: z.string().trim().max(1000).optional(),
    observedOn: day,
  }),

  invoicesQuery: z.object({
    status: z.enum(['DRAFT', 'SENT', 'PAID', 'VOID']).optional(),
    projectId: z.string().optional(),
    month: month.optional(),
    overdue: bool.optional(),
    cursor: z.string().optional(),
    limit,
  }),
  generateInvoices: z.object({
    month,
    /** Omit to generate for every PAID project that has none for that month. */
    projectIds: z.array(z.string()).optional(),
  }),
  updateInvoice: z.object({
    lines: z.array(lineSchema).max(50).optional(),
    taxCents: z.number().int().min(0).optional(),
    notes: z.string().max(2000).nullable().optional(),
    dueAt: z.string().datetime().optional(),
    billTo: z
      .object({name: z.string().min(1), email: z.string().email(), address: z.string().nullable().optional()})
      .optional(),
  }),
  markPaid: z.object({
    paymentRef: z.string().trim().max(200).optional(),
    paidAt: z.string().datetime().optional(),
  }),
  voidInvoice: z.object({reason: note}),

  mtaSuspend: z.object({note, durationMinutes: z.number().int().min(1).max(10080).optional()}),
  mtaResume: z.object({note}),
  mtaSetStatus: z.object({status: z.string().min(1).max(40), note}),
  mtaTick: z.object({dryRun: z.boolean().default(true)}),
} as const;

const providerGroup = z.enum(['gmail', 'yahoo', 'microsoft', 'apple', 'aol', 'other']);

export const AdminMonitoringSchemas = {
  alertRule: z.object({
    name: z.string().trim().min(2).max(120),
    enabled: z.boolean().default(true),
    scope: z.enum(['global', 'project', 'domain', 'ip', 'pool', 'provider']),
    metric: z.enum([
      'hard_bounce_rate',
      'policy_block_rate',
      'bounce_rate',
      'deferral_rate',
      'complaint_rate',
      'delivery_rate',
      'deferral_spike',
      'volume_drop',
      'blocklisted',
    ]),
    providerGroup: providerGroup.nullable().optional(),
    operator: z.enum(['gt', 'lt']).default('gt'),
    threshold: z.number().min(0),
    windowMinutes: z.number().int().min(5).max(1440).default(60),
    minSample: z.number().int().min(1).max(100000).default(50),
    severity: z.enum(['WARNING', 'CRITICAL']).default('WARNING'),
    cooldownMinutes: z.number().int().min(5).max(10080).default(60),
    channelIds: z.array(z.string()).default([]),
  }),
  alertRulePatch: z.object({
    enabled: z.boolean().optional(),
    threshold: z.number().min(0).optional(),
    windowMinutes: z.number().int().min(5).max(1440).optional(),
    minSample: z.number().int().min(1).max(100000).optional(),
    severity: z.enum(['WARNING', 'CRITICAL']).optional(),
    cooldownMinutes: z.number().int().min(5).max(10080).optional(),
    channelIds: z.array(z.string()).optional(),
    name: z.string().trim().min(2).max(120).optional(),
  }),
  alertChannel: z.object({
    type: z.enum(['SLACK', 'DISCORD', 'EMAIL', 'WEBHOOK']),
    name: z.string().trim().min(1).max(80),
    target: z.string().trim().min(3).max(1000),
    enabled: z.boolean().default(true),
  }),
  alertEventsQuery: z.object({
    status: z.enum(['FIRING', 'RESOLVED']).optional(),
    severity: z.enum(['WARNING', 'CRITICAL']).optional(),
    projectId: z.string().optional(),
    ruleId: z.string().optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  }),
  alertMute: z.object({minutes: z.number().int().min(5).max(10080)}),
  reputationQuery: z.object({type: z.enum(['ip', 'domain']).default('ip')}),
  matrixQuery: z.object({
    rowDimension: z.enum(['project', 'domain']).default('project'),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  explainQuery: z.object({
    code: z.string().max(40).optional(),
    response: z.string().max(1000).optional(),
    provider: providerGroup.optional(),
  }),
  sharedReport: z.object({
    projectId: z.string(),
    name: z.string().trim().min(1).max(120),
    days: z.number().int().min(1).max(90).default(7),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  }),
  ask: z.object({question: z.string().trim().min(3).max(1000)}),
} as const;
