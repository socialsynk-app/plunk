import {describe, expect, it} from 'vitest';

import {MAIL_FROM_SUBDOMAIN} from '../../app/constants';
import {mtaEnvelopeSender, mtaMessageId, toCrlf} from '../MailTransport';

describe('MTA inject shaping', () => {
  it('converts bare LF to CRLF without doubling endings that are already CRLF', () => {
    expect(toCrlf('a\nb\r\nc\n')).toBe('a\r\nb\r\nc\r\n');
  });

  it('builds the bounce envelope from the From domain', () => {
    expect(mtaEnvelopeSender('ada@example.com')).toBe(`bounces@${MAIL_FROM_SUBDOMAIN}.example.com`);
  });

  it('uses the email id as the message id when there is a row', () => {
    expect(mtaMessageId('email-1')).toBe('mta:email-1');
    expect(mtaMessageId()).toMatch(/^mta:test-/);
  });
});
