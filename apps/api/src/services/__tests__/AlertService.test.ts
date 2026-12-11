import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {assertPublicUrl, isPrivateAddress, maskTarget} from '../AlertChannelService.js';
import {AlertService, buildMessage, computeMetric, emptyWindow, ensureBuiltInRules, isBreach} from '../AlertService.js';

const sent = vi.hoisted(() => ({calls: [] as {kind: string; subject: string}[]}));
vi.mock('../AlertChannelService.js', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  deliverSafe: vi.fn(async (_c: unknown, n: {kind: string; subjectLabel: string}) => {
    sent.calls.push({kind: n.kind, subject: n.subjectLabel});
    return {ok: true};
  }),
}));

const prisma = getPrismaClient();

describe('metric math', () => {
  const w = {...emptyWindow(), delivered: 90, hard: 5, policy: 5, soft: 25, complaints: 1};
  it('computes rates over final outcomes', () => {
    expect(computeMetric('bounce_rate', w)).toEqual({value: 10, sample: 100});
    expect(computeMetric('hard_bounce_rate', w).value).toBe(5);
    expect(computeMetric('delivery_rate', w).value).toBe(90);
    expect(computeMetric('complaint_rate', w).value).toBeCloseTo(1.11, 2);
    expect(computeMetric('deferral_rate', w)).toEqual({value: 20, sample: 125});
  });
  it('has no value without a denominator', () => {
    expect(computeMetric('bounce_rate', emptyWindow()).value).toBeNull();
  });
  it('compares against the previous window', () => {
    expect(computeMetric('deferral_spike', {...emptyWindow(), soft: 40, prevSoft: 10}).value).toBe(4);
    expect(computeMetric('deferral_spike', {...emptyWindow(), soft: 40}).value).toBe(40);
    const drop = computeMetric('volume_drop', {...emptyWindow(), delivered: 20, prevDelivered: 100});
    expect(drop).toEqual({value: 20, sample: 100});
  });
  it('honours the operator', () => {
    expect(isBreach(3, 'gt', 2)).toBe(true);
    expect(isBreach(2, 'gt', 2)).toBe(false);
    expect(isBreach(80, 'lt', 90)).toBe(true);
  });
  it('writes a readable message', () => {
    const msg = buildMessage(
      {metric: 'bounce_rate', operator: 'gt', threshold: 2, windowMinutes: 60, providerGroup: null} as never,
      {label: 'Acme', value: 5, sample: 200},
    );
    expect(msg).toContain('Acme');
    expect(msg).toContain('above 2%');
  });
});

describe('SSRF guard and masking', () => {
  it('flags private addresses', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '172.16.0.1', '::1', 'fd00::1']) {
      expect(isPrivateAddress(a)).toBe(true);
    }
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
  });
  it('rejects unsafe urls', () => {
    expect(() => assertPublicUrl('https://127.0.0.1/hook')).toThrow();
    expect(() => assertPublicUrl('https://10.0.0.5/hook')).toThrow();
    expect(() => assertPublicUrl('https://169.254.169.254/latest')).toThrow();
    expect(() => assertPublicUrl('http://hooks.example.com/x')).toThrow();
    expect(() => assertPublicUrl('https://user:pw@hooks.example.com/x')).toThrow();
    expect(() => assertPublicUrl('https://hooks.example.com/x')).not.toThrow();
  });
  it('never leaks the secret path when masking', () => {
    const masked = maskTarget('SLACK', 'https://hooks.slack.com/services/T000/B000/SECRETSECRET');
    expect(masked).not.toContain('SECRET');
    expect(masked).toContain('hooks.slack.com');
    expect(maskTarget('EMAIL', 'alice@example.com')).not.toContain('alice');
  });
});

describe('state machine', () => {
  beforeEach(async () => {
    sent.calls.length = 0;
    AlertService.resetSeedState();
    await prisma.alertEvent.deleteMany();
    await prisma.alertRule.deleteMany();
    await prisma.alertChannel.deleteMany();
    await prisma.mtaEvent.deleteMany();
  });
  afterEach(() => vi.useRealTimers());

  async function seed(projectId: string, hard: number, delivered: number, at = new Date(Date.now() - 5 * 60_000)) {
    const tag = `${projectId}-${Math.random()}`;
    const kinds = [...Array.from({length: hard}, () => 'HARD' as const), ...Array.from({length: delivered}, () => 'DELIVERED' as const)];
    await prisma.mtaEvent.createMany({
      data: kinds.map((kind, n) => ({
        id: `${tag}-${n}`,
        occurredAt: at,
        projectId,
        type: kind === 'HARD' ? 'Bounce' : 'Delivery',
        kind,
        recipientDomain: 'gmail.com',
        fromDomain: 'acme.test',
        egressSource: 'ip1',
        egressPool: 'pool1',
      })),
    });
  }

  async function projectRule(extra: Record<string, unknown> = {}) {
    // Built-ins are seeded by evaluateAll; keep them out of the way of the rule under test.
    await ensureBuiltInRules();
    await prisma.alertRule.updateMany({data: {enabled: false}});
    await prisma.alertChannel.create({data: {type: 'SLACK', name: 'c', target: 'https://hooks.example.com/x'}});
    return prisma.alertRule.create({
      data: {
        name: 'r',
        scope: 'project',
        metric: 'bounce_rate',
        threshold: 2,
        minSample: 50,
        windowMinutes: 60,
        cooldownMinutes: 60,
        ...extra,
      },
    });
  }

  it('opens once, does not duplicate, then resolves', async () => {
    const {project} = await factories.createUserWithProject();
    await projectRule();
    await seed(project.id, 10, 90);

    expect((await AlertService.evaluateAll()).opened).toBe(1);
    expect((await AlertService.evaluateAll()).opened).toBe(0);
    expect(await prisma.alertEvent.count({where: {status: 'FIRING'}})).toBe(1);
    const ev = await prisma.alertEvent.findFirstOrThrow();
    expect(ev.projectId).toBe(project.id);
    expect((ev.details as {topReasons: unknown[]}).topReasons).toBeDefined();

    const later = await AlertService.evaluateAll(new Date(Date.now() + 3 * 3600_000));
    expect(later.resolved).toBe(1);
    expect((await prisma.alertEvent.findFirstOrThrow()).status).toBe('RESOLVED');
    expect(sent.calls.map(c => c.kind)).toEqual(['firing', 'resolved']);
  });

  it('ignores subjects under minSample', async () => {
    const {project} = await factories.createUserWithProject();
    await projectRule({minSample: 500});
    await seed(project.id, 10, 90);
    expect((await AlertService.evaluateAll()).opened).toBe(0);
  });

  it('skips simulated mail', async () => {
    const {project} = await factories.createUserWithProject();
    await projectRule();
    await seed(project.id, 10, 90);
    await prisma.mtaEvent.updateMany({data: {simulated: true}});
    expect((await AlertService.evaluateAll()).opened).toBe(0);
  });

  it('renotifies after the cooldown and stays quiet when muted', async () => {
    const {project} = await factories.createUserWithProject();
    await projectRule({cooldownMinutes: 10});
    await seed(project.id, 10, 90);
    await AlertService.evaluateAll();
    expect(sent.calls).toHaveLength(1);

    await AlertService.evaluateAll(new Date(Date.now() + 5 * 60_000));
    expect(sent.calls).toHaveLength(1);

    await AlertService.evaluateAll(new Date(Date.now() + 15 * 60_000));
    expect(sent.calls).toHaveLength(2);

    const ev = await prisma.alertEvent.findFirstOrThrow();
    await prisma.alertEvent.update({where: {id: ev.id}, data: {mutedUntil: new Date(Date.now() + 3600_000)}});
    await AlertService.evaluateAll(new Date(Date.now() + 40 * 60_000));
    expect(sent.calls).toHaveLength(2);
  });

  it('seeds built-in rules once and keeps operator tweaks', async () => {
    await ensureBuiltInRules();
    expect(await prisma.alertRule.count()).toBeGreaterThanOrEqual(12);
    await prisma.alertRule.update({where: {key: 'bounce.project.crit'}, data: {threshold: 9}});
    expect(await ensureBuiltInRules()).toBe(0);
    expect((await prisma.alertRule.findUniqueOrThrow({where: {key: 'bounce.project.crit'}})).threshold).toBe(9);
  });
});
