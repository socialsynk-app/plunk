![Emailmile homepage: Email that reaches the inbox](docs/hero.png)

<h1 align="center">Emailmile</h1>

<p align="center">
  A fork of <a href="https://github.com/useplunk/plunk">Plunk</a> that sends through mail servers we run, instead of Amazon SES.
</p>

<p align="center">
  <a href="https://emailmile.com">emailmile.com</a>
  ·
  <a href="LICENSE">AGPL-3.0</a>
  ·
  <a href="https://github.com/useplunk/plunk">Upstream</a>
</p>

## What this is

Emailmile is the hosted product. This repository is the application: the API, the dashboard, the marketing site, the docs, and the SMTP relay.

It is a fork of [useplunk/plunk](https://github.com/useplunk/plunk), kept on the `next` branch and still licensed AGPL-3.0. Upstream sends with Amazon SES. This fork can still do that. The hosted product does not. It injects mail into our own MTA.

`MAIL_TRANSPORT` chooses the path:

- `mta` injects each message over HTTP into our mail server. Delivery, bounces, and inbound mail come back on `/webhooks/mta` and `/webhooks/mta/inbound`. This is what emailmile.com runs.
- `ses` keeps the original SES client, configuration set, and account tags. Use it only for a deployment that is actually on SES.

The mail-server policy, IP pools, DKIM key, and host install are not in this repository. They live in the private platform repo (`pankajrathi95/emailmile`), checked out beside this one as `platform/`. Do not copy that host layout into public docs. The public wiki describes the product contract, not how to stand up the mail server.

Package names inside the monorepo stay `@plunk/*`. That is the workspace scope, not the product name.

## Layout

| Path | What it is |
| --- | --- |
| `apps/api` | HTTP API and the BullMQ worker that sends mail |
| `apps/web` | Customer dashboard |
| `apps/admin` | Operator portal: customers, billing, deliverability |
| `apps/landing` | Marketing site |
| `apps/wiki` | Public docs |
| `apps/smtp` | SMTP relay into the API |
| `apps/mcp` | MCP server for agents |
| `packages/db` | Prisma schema |
| `packages/email` | Email templates |

## Sending

With `MAIL_TRANSPORT=mta` the API builds the raw message, signs nothing itself, and POSTs it to `MTA_INJECT_URL`. The MTA signs with the DKIM selector `emailmile` and the single key on that host. Customers publish `emailmile._domainkey` on their own domain. The return path is `bounces@<mail-from>.<domain>`.

`MTA_INJECT_URL`, `MTA_AUTH_TOKEN`, `MTA_INJECT_TOKEN`, and `MTA_ADMIN_URL` are the settings that talk to that server. `MTA_CONTROL_URL` is the separate control dashboard, not the inject listener.

Neither plan adds an Emailmile badge to the message.

## Plans

Free plan: 3,000 emails a month, no daily cap. Paid plan: $0.25 per 1,000 emails. Contacts are unlimited on both. Hosted billing is manual (`BILLING_MODE=manual`), not Stripe.

## Develop

Node 24 or newer. Yarn 4.9.1 (`node .yarn/releases/yarn-4.9.1.cjs`). From this directory:

```bash
node .yarn/releases/yarn-4.9.1.cjs services:up
node .yarn/releases/yarn-4.9.1.cjs dev
```

The marketing site alone is `node .yarn/releases/yarn-4.9.1.cjs workspace landing dev` on port 4000. Docs are the `wiki` workspace on port 1000.

More detail for agents is in [CLAUDE.md](CLAUDE.md).

## License

AGPL-3.0. See [LICENSE](LICENSE). A hosted, modified version must offer its source. This fork’s source is [socialsynk-app/plunk](https://github.com/socialsynk-app/plunk).
