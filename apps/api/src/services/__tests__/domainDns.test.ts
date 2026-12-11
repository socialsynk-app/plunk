import {describe, expect, it} from 'vitest';

import {
  assertDkimPublicKey,
  buildSpfRecord,
  domainDnsMatches,
  publicDkimRecord,
  type DomainDnsAnswers,
} from '../domainDns.js';

const PUBLIC_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA';
const SPF = 'v=spf1 ip4:203.0.113.10 ip4:203.0.113.11 -all';
const BOUNCE_MX = 'lastmile-mta-1.eastus.cloudapp.azure.com';

function answers(overrides: Partial<DomainDnsAnswers> = {}): DomainDnsAnswers {
  return {
    dkimTxt: [[`v=DKIM1; k=rsa; p=${PUBLIC_KEY}`]],
    spfTxt: [[SPF]],
    mx: [{exchange: BOUNCE_MX, priority: 10}],
    ...overrides,
  };
}

describe('domainDnsMatches', () => {
  it('verifies when the TXT p= value, the SPF record, and the MX all match', () => {
    const match = domainDnsMatches(answers(), {publicKey: PUBLIC_KEY, spf: SPF, bounceMx: BOUNCE_MX});

    expect(match).toEqual({dkim: true, spf: true, mx: true, verified: true});
  });

  it('joins chunked DKIM TXT strings and ignores whitespace inside p=', () => {
    const match = domainDnsMatches(
      answers({
        dkimTxt: [[`v=DKIM1; k=rsa; p=${PUBLIC_KEY.slice(0, 10)}`, `${PUBLIC_KEY.slice(10)}`]],
      }),
      {publicKey: `  ${PUBLIC_KEY}  `, spf: SPF, bounceMx: BOUNCE_MX},
    );

    expect(match.dkim).toBe(true);
    expect(match.verified).toBe(true);
  });

  it('stays unverified when the published p= value is different', () => {
    const match = domainDnsMatches(answers({dkimTxt: [['v=DKIM1; k=rsa; p=different-key']]}), {
      publicKey: PUBLIC_KEY,
      spf: SPF,
      bounceMx: BOUNCE_MX,
    });

    expect(match.dkim).toBe(false);
    expect(match.spf).toBe(true);
    expect(match.mx).toBe(true);
    expect(match.verified).toBe(false);
  });

  it('stays unverified when the MAIL FROM MX is missing', () => {
    const match = domainDnsMatches(answers({mx: null}), {publicKey: PUBLIC_KEY, spf: SPF, bounceMx: BOUNCE_MX});

    expect(match.dkim).toBe(true);
    expect(match.mx).toBe(false);
    expect(match.verified).toBe(false);
  });

  it('accepts an MX exchange with a trailing dot and different priority', () => {
    const match = domainDnsMatches(answers({mx: [{exchange: `${BOUNCE_MX}.`, priority: 20}]}), {
      publicKey: PUBLIC_KEY,
      spf: SPF,
      bounceMx: BOUNCE_MX.toUpperCase(),
    });

    expect(match.mx).toBe(true);
    expect(match.verified).toBe(true);
  });

  it('matches SPF with collapsed spacing and different case', () => {
    const match = domainDnsMatches(answers({spfTxt: [[`"${SPF.toUpperCase().replace(/ /g, '  ')}"`]]}), {
      publicKey: PUBLIC_KEY,
      spf: SPF,
      bounceMx: BOUNCE_MX,
    });

    expect(match.spf).toBe(true);
    expect(match.verified).toBe(true);
  });

  it('stays unverified when the public key, SPF, or bounce MX is not configured', () => {
    expect(domainDnsMatches(answers(), {publicKey: '', spf: SPF, bounceMx: BOUNCE_MX}).verified).toBe(false);
    expect(domainDnsMatches(answers(), {publicKey: PUBLIC_KEY, spf: null, bounceMx: BOUNCE_MX}).verified).toBe(false);
    expect(domainDnsMatches(answers(), {publicKey: PUBLIC_KEY, spf: SPF, bounceMx: ''}).verified).toBe(false);
  });
});

describe('public DKIM record', () => {
  it('returns the TXT value and never a private key', () => {
    expect(publicDkimRecord(` ${PUBLIC_KEY} `)).toBe(`v=DKIM1; k=rsa; p=${PUBLIC_KEY}`);
    expect(publicDkimRecord('')).toBeNull();
    expect(publicDkimRecord('-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----')).toBeNull();
    expect(assertDkimPublicKey(PUBLIC_KEY)).toBe(PUBLIC_KEY);
    expect(() => assertDkimPublicKey('-----BEGIN PRIVATE KEY-----')).toThrow(/public p= value/);
  });

  it('builds SPF from an include or from egress addresses', () => {
    expect(buildSpfRecord('spf.example.com', '203.0.113.10')).toBe('v=spf1 include:spf.example.com -all');
    expect(buildSpfRecord('', '203.0.113.10, 203.0.113.11')).toBe('v=spf1 ip4:203.0.113.10 ip4:203.0.113.11 -all');
    expect(buildSpfRecord('  ', ' , ')).toBeNull();
  });
});
