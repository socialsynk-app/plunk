import {describe, expect, it} from 'vitest';

import {MAIL_FROM_SUBDOMAIN} from '../../app/constants';
import {kumoEnvelopeSender, kumoMessageId, toCrlf} from '../MailTransport';

describe('Kumo inject shaping', () => {
  it('converts bare LF to CRLF without doubling endings that are already CRLF', () => {
    expect(toCrlf('a\nb\r\nc\n')).toBe('a\r\nb\r\nc\r\n');
  });

  it('builds the bounce envelope from the From domain', () => {
    expect(kumoEnvelopeSender('ada@example.com')).toBe(`bounces@${MAIL_FROM_SUBDOMAIN}.example.com`);
  });

  it('uses the email id as the message id when there is a row', () => {
    expect(kumoMessageId('email-1')).toBe('kumo:email-1');
    expect(kumoMessageId()).toMatch(/^kumo:test-/);
  });
});
