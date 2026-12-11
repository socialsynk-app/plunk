import {Controller, Get} from '@overnightjs/core';
import type {Request, Response} from 'express';

import {
  API_URI,
  BILLING_MODE,
  AUTHENTIK_OAUTH_ENABLED,
  AWS_SES_REGION,
  DASHBOARD_URI,
  DISABLE_SIGNUPS,
  GITHUB_OAUTH_ENABLED,
  GOOGLE_OAUTH_ENABLED,
  LANDING_URI,
  DKIM_PUBLIC_KEY,
  DKIM_SELECTOR,
  KUMO_BOUNCE_MX,
  KUMO_EGRESS_IPS,
  KUMO_INBOUND_MX,
  KUMO_SPF_INCLUDE,
  MAIL_FROM_SUBDOMAIN,
  MAIL_TRANSPORT,
  NODE_ENV,
  S3_ENABLED,
  SMTP_DOMAIN,
  SMTP_ENABLED,
  SMTP_PORT_SECURE,
  SMTP_PORT_SUBMISSION,
  STRIPE_ENABLED,
  TRACKING_TOGGLE_ENABLED,
  TURNSTILE_ENABLED,
  TURNSTILE_SITE_KEY,
  SHOW_SPONSOR,
  TWO_FACTOR_ENABLED,
  WIKI_URI,
} from '../app/constants.js';
import {buildSpfRecord, publicDkimRecord} from '../services/domainDns.js';

@Controller('config')
export class Config {
  /**
   * GET /config
   * Expose a unified view of instance capabilities and feature flags for frontends.
   */
  @Get('')
  public getConfig(req: Request, res: Response) {
    return res.status(200).json({
      environment: NODE_ENV,
      urls: {
        api: API_URI,
        dashboard: DASHBOARD_URI,
        landing: LANDING_URI,
        wiki: WIKI_URI || null,
      },
      features: {
        billing: {
          // Stripe billing is active. Existing consumers hide Stripe UI when false.
          enabled: STRIPE_ENABLED && BILLING_MODE === 'stripe',
          mode: BILLING_MODE,
        },
        storage: {
          s3Enabled: S3_ENABLED,
        },
        authProviders: {
          authentik: AUTHENTIK_OAUTH_ENABLED,
          github: GITHUB_OAUTH_ENABLED,
          google: GOOGLE_OAUTH_ENABLED,
        },
        signup: {
          signupsDisabled: DISABLE_SIGNUPS,
        },
        captcha: {
          turnstileSiteKey: TURNSTILE_ENABLED ? TURNSTILE_SITE_KEY : null,
        },
        twoFactor: {
          enabled: TWO_FACTOR_ENABLED,
        },
        email: {
          trackingToggleEnabled: TRACKING_TOGGLE_ENABLED,
        },
        sponsor: {
          enabled: SHOW_SPONSOR,
        },
        smtp: {
          enabled: SMTP_ENABLED,
          domain: SMTP_ENABLED ? SMTP_DOMAIN : null,
          ports: SMTP_ENABLED
            ? {
                secure: SMTP_PORT_SECURE,
                submission: SMTP_PORT_SUBMISSION,
              }
            : null,
        },
      },
      aws: {
        sesRegion: AWS_SES_REGION,
        mailFromSubdomain: MAIL_FROM_SUBDOMAIN,
      },
      mail: {
        transport: MAIL_TRANSPORT,
        mailFromSubdomain: MAIL_FROM_SUBDOMAIN,
        dkimSelector: DKIM_SELECTOR,
        dkimRecord: publicDkimRecord(DKIM_PUBLIC_KEY),
        bounceMx: KUMO_BOUNCE_MX || null,
        inboundMx: KUMO_INBOUND_MX || null,
        spf: buildSpfRecord(KUMO_SPF_INCLUDE, KUMO_EGRESS_IPS),
      },
    });
  }
}
