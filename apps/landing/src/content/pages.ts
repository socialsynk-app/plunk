import {CHANGELOG, formatDay, groupByMonth} from './changelog';

export const MARKDOWN_PAGES: Record<string, string> = {
  'index': `# Emailmile — The Open-Source Email Platform

Transactional emails, marketing campaigns, and workflow automation — in one platform.
Open source, $0.25 per 1,000 emails, no contact limits.

[Get started free](https://emailmile.com/auth/signup) | [Read the docs](https://emailmile.com)

---

## Key facts

| Metric | Value |
|--------|-------|
| Price | $0.25 / 1,000 emails |
| GitHub stars | 5,000+ |
| Contacts | Unlimited, always free |
| Setup time | < 5 minutes |
| License | AGPL-3.0 |

---

## Replace your email stack

One tool in place of Resend, SendGrid, Mailchimp, Customer.io, and Mailgun.

- [Emailmile vs Resend](/vs/resend)
- [Emailmile vs SendGrid](/vs/sendgrid)
- [Emailmile vs Mailchimp](/vs/mailchimp)
- [Emailmile vs Customer.io](/vs/customerio)
- [Emailmile vs Mailgun](/vs/mailgun)

---

## Why Emailmile

### Setup — < 5 min
Most email platforms take days to configure. Emailmile is running in under five minutes — domain, DKIM, and first send included.

### Pricing — 0 limits
Other platforms charge more as your list grows. Emailmile stores unlimited contacts for free and bills only on send.

### Ownership — AGPL-3.0
Closed-source platforms own your stack. Emailmile is fully inspectable, and you can export your data any time.

---

## Features

### Workflow Automation
Visual builder for complex email sequences with triggers, delays, and conditional logic. No code required.

### Dynamic Segments
Real-time audience segmentation based on contact data and behavior.

### Campaign Management
Broadcast emails with scheduling and performance tracking.

### Analytics
Detailed metrics on opens, clicks, bounces, and conversions across campaigns.

### Inbound Email
Receive and process incoming emails with webhook notifications.

### Custom Domains
Brand consistency with DKIM authentication and custom sending domains.

---

## Data model

Every interaction flows into a single contact record — transactional, campaign, and workflow events unified in one source of truth.

- **Transactional** — Receipts, password resets, event-driven sends
- **Campaigns** — Newsletters, product launches, announcements
- **Workflows** — Onboarding sequences, drip campaigns

---

## Open source

- **License**: AGPL-3.0
- **Hosting**: EU-hosted, GDPR compliant
- **Community**: 5,000+ GitHub stars

[View on GitHub](https://github.com/socialsynk-app/plunk)

---

## Pricing comparison

**Emailmile: $0.25 / 1,000 emails**

| Provider | Price / 1,000 emails |
|----------|--------------|
| Emailmile | $0.25 |
| Mailgun | $3.00 |
| SendGrid | $2.00 |
| Mailchimp | $4.00 |

*Based on plans matching Emailmile at 10,000 emails per month. Other providers' prices are as published in USD.*

[Full pricing details](/pricing)

---

## Testimonials

> "Transparent and intuitive UI, extremely easy setup & automation and great support."
> — Artur Czemiel, Founder at GraphQL Editor

> "I've been using Emailmile for building & sending out marketing emails and genuinely love it!"
> — Joe Ashwell, Founder at UnwindHR

> "I loved the ease of use, beautiful UI and great UX. Everything simply works."
> — Alisson Leal, Founder at Brapi

> "Clean design, easy to understand, fair pricing."
> — Pierre Jacquel, Founder at Landingly

> "Simple to use, efficient and no regrets!"
> — Noah Di Gesu, Founder at Smoothey

> "Lots of care put into Emailmile"
> — Jonni Lundy, Founding Operations Manager at Resend

---

## FAQ

**How is Emailmile different from other email automation tools?**
Emailmile is built for SaaS businesses, indie hackers, and developers. Create complex automated email flows and trigger them from anywhere through a single API call.

**Can I use Emailmile for transactional emails?**
Yes. Emailmile handles transactional emails — sign-ups, cancellations, plan changes — alongside marketing emails in the same platform.

**Can I use Emailmile for newsletters?**
Yes. Emailmile lets you send newsletters and broadcast emails to your full list or any segment.

**What programming languages does Emailmile support?**
Any language capable of HTTP requests. Emailmile provides a REST API that works with any HTTP client, plus SMTP for frameworks that already send mail.

**How much does Emailmile cost?**
Free plan includes 3,000 emails/month, with no daily cap. Paid plan is $0.25 per 1,000 emails with no contact limits.

---

Start sending in 5 minutes. Free plan available. No contact limits, no surprises.

[Create free account](https://emailmile.com/auth/signup) | [Read the docs](https://emailmile.com)
`,

  'pricing': `# Emailmile Pricing — Simple, Transparent

---

## Plans

### Free forever

**3,000 emails / month** — No credit card required, no daily cap

Includes:
- Transactional emails
- Workflow automation
- Campaign broadcasts
- Inbound email
- Email validation
- Custom domains
- Click & open tracking
- Unlimited contacts

[Start for free](https://emailmile.com/auth/signup)

---

### Pay as you grow

**$0.25 / 1,000 emails** — No base fee

Includes everything in Free, plus:
- Monthly spend cap
- Unlimited emails

[Get started](https://emailmile.com/auth/signup)

---

## Every feature, every plan

No feature tiers, no add-ons, no surprises.

| Feature | Description |
|---------|-------------|
| Transactional emails | API and SMTP delivery for receipts, password resets, and event-driven email. |
| Workflow automation | Event-triggered sequences with delays, conditions, and branching logic. |
| Campaign broadcasts | Send newsletters and announcements to your full list or a targeted segment. |
| Inbound email | Receive email on your domain and get every message delivered to your app as a webhook. |
| Email validation | Catch typos, disposable domains, and missing MX records before you send. |
| Unlimited contacts | Store as many contacts as you need. Growing your list never costs more. |
| Full API access | REST API and SMTP, usable from any language. |
| Custom domains | Send from your own domain with DKIM, SPF, and DMARC set up automatically. |
| Audience segmentation | Dynamic segments built on behavior, attributes, and engagement data. |
| Analytics & tracking | Opens, clicks, bounces, and unsubscribes. Real data, no guessing. |
| Open source | AGPL-3.0 licensed. Inspect the code or contribute. |

---

Start sending in 5 minutes. Free plan, no credit card required.

[Create free account](https://emailmile.com/auth/signup) | [See pricing](https://emailmile.com/pricing)
`,

  'features/workflows': `# Workflow Automation — Emailmile

Visual builder for complex email sequences with triggers, delays, and conditional logic. No code required.

[Get started free](https://emailmile.com/auth/signup) | [Documentation](https://emailmile.com)

---

## What are workflows?

Workflows are automated email sequences that trigger based on events in your application. Define who receives emails, when they receive them, and what conditions must be met — all without writing code.

## Key capabilities

- **Event-triggered**: Start workflows from any API event
- **Delays**: Wait minutes, hours, or days between steps
- **Conditional branching**: Branch paths based on contact data or behavior
- **Visual builder**: Drag-and-drop interface, no code required
- **Unlimited steps**: As complex as your use case demands

## Use cases

- **Onboarding sequences**: Welcome new users and guide them to activation
- **Drip campaigns**: Nurture leads over time with educational content
- **Re-engagement**: Win back inactive contacts automatically
- **Lifecycle emails**: Upgrades, renewals, cancellations

[Back to features](/features) | [Pricing](/pricing)
`,

  'features/segments': `# Dynamic Segments — Emailmile

Real-time audience segmentation based on contact data and behavior.

[Get started free](https://emailmile.com/auth/signup)

---

## What are segments?

Segments are dynamic groups of contacts that update automatically as contact data changes. Target campaigns and workflows to exactly the right audience without manual list management.

## Capabilities

- **Attribute-based**: Filter by any contact property
- **Behavior-based**: Segment by email opens, clicks, and engagement
- **Real-time**: Segments update instantly as contact data changes
- **Combinable**: AND/OR logic for complex targeting
- **Unlimited contacts**: No per-segment contact limits

[Back to features](/features) | [Pricing](/pricing)
`,

  'features/inbound-email': `# Inbound Email — Emailmile

Receive and process incoming emails with webhook notifications.

[Get started free](https://emailmile.com/auth/signup)

---

## What is inbound email?

Inbound email lets your application receive emails sent to your Emailmile domain. When a message arrives, Emailmile parses it and delivers the content to your webhook endpoint in real time.

## Capabilities

- **Webhook delivery**: Parsed email payload posted to your endpoint
- **Security checks**: Spam, virus, SPF, DKIM and DMARC results on every message
- **Custom addresses**: Route different addresses to different webhooks
- **Workflow triggers**: Start an automation from any inbound message

[Back to features](/features) | [Pricing](/pricing)
`,

  'features/email-editor': `# Email Editor — Emailmile

Design beautiful emails with a drag-and-drop builder or write in Markdown.

[Get started free](https://emailmile.com/auth/signup)

---

## What is the email editor?

Emailmile's email editor lets you build professional emails without writing HTML. Choose from the visual drag-and-drop builder or write in Markdown — both export to responsive HTML email.

## Capabilities

- **Drag-and-drop builder**: Compose layouts with blocks and columns
- **Markdown mode**: Write in plain text, render as rich email
- **Responsive**: Emails adapt to any screen size automatically
- **Preview**: See how your email looks on desktop and mobile
- **Reusable templates**: Save and reuse your designs

[Back to features](/features) | [Pricing](/pricing)
`,

  'features/smtp': `# SMTP — Emailmile

Send emails through Emailmile using standard SMTP — no API changes required.

[Get started free](https://emailmile.com/auth/signup)

---

## SMTP access

Emailmile provides SMTP credentials so you can send emails from any application or framework that supports standard SMTP. Drop in your Emailmile credentials and start sending immediately — no code changes needed beyond configuration.

## Details

- **Host**: SMTP endpoint provided in your dashboard
- **Port**: 587 (TLS) or 465 (SSL)
- **Authentication**: Username and password from your Emailmile project
- **Compatible with**: Any language, framework, or tool that supports SMTP

[Back to features](/features) | [Pricing](/pricing) | [Documentation](https://emailmile.com)
`,

  'features/mcp': `# MCP Server — Emailmile

Connect Emailmile to Claude, Cursor, and any Model Context Protocol client. Forty-five tools for transactional email, contacts, segments, campaigns, and workflows.

[Get started free](https://emailmile.com/auth/signup) | [Documentation](https://emailmile.com/mcp-server)

---

## Setup

The server is published as \`@plunk/mcp\`. You need a secret key (\`sk_emailmile_…\`). Create one in Settings → General → API keys, with only the permissions the agent needs.

\`\`\`bash
claude mcp add emailmile --env EMAILMILE_API_KEY=sk_your_key -- npx -y @plunk/mcp
\`\`\`

For Claude Desktop, Cursor, or any other client, add it to your MCP config:

\`\`\`json
{
  "mcpServers": {
    "emailmile": {
      "command": "npx",
      "args": ["-y", "@plunk/mcp"],
      "env": {
        "EMAILMILE_API_KEY": "sk_your_key"
      }
    }
  }
}
\`\`\`

## Tools

**Read-only** — the only tools registered when \`EMAILMILE_READ_ONLY=true\`: \`emailmile_list_contacts\`, \`emailmile_get_contact\`, \`emailmile_get_email\`, \`emailmile_verify_email\`, \`emailmile_list_templates\`, \`emailmile_list_campaigns\`, \`emailmile_get_campaign\`, \`emailmile_get_campaign_stats\`, \`emailmile_list_segments\`, \`emailmile_list_domains\`, \`emailmile_check_domain\`, \`emailmile_list_workflows\`, \`emailmile_get_workflow\`, \`emailmile_check_workflow\`, \`emailmile_list_workflow_fields\`, \`emailmile_list_workflow_executions\`, \`emailmile_get_workflow_execution\`

**Writing**: \`emailmile_create_contact\`, \`emailmile_update_contact\`, \`emailmile_subscribe_contact\`, \`emailmile_unsubscribe_contact\`, \`emailmile_delete_contact\`, \`emailmile_send_email\`, \`emailmile_reschedule_email\`, \`emailmile_cancel_email\`, \`emailmile_track_event\`, \`emailmile_create_template\`, \`emailmile_create_campaign\`, \`emailmile_test_campaign\`, \`emailmile_send_campaign\`, \`emailmile_cancel_campaign\`, \`emailmile_create_segment\`, \`emailmile_create_workflow\`, \`emailmile_update_workflow\`, \`emailmile_duplicate_workflow\`, \`emailmile_delete_workflow\`, \`emailmile_add_workflow_step\`, \`emailmile_add_workflow_steps\`, \`emailmile_update_workflow_step\`, \`emailmile_delete_workflow_step\`, \`emailmile_connect_workflow_steps\`, \`emailmile_disconnect_workflow_steps\`, \`emailmile_set_workflow_enabled\`, \`emailmile_start_workflow_execution\`, \`emailmile_cancel_workflow_executions\`

Workflows are created disabled. The agent adds steps (emails, delays, yes/no and multi-branch conditions), and \`emailmile_check_workflow\` reports anything that would fail at run time; enabling is refused while such errors remain.

## Safety

- **Sends ask you first.** Sending a campaign, or an email to more than one recipient, prompts you and shows the recipient count. Enabling a workflow that sends email asks too. The confirmation comes from you through your MCP client, not from the model.
- **Read-only mode is structural.** With \`EMAILMILE_READ_ONLY=true\` the mutating tools are never registered, so they cannot be invoked at all.
- **Account actions are out of reach.** Billing, project deletion, team members and API keys require a dashboard session, so no tool can touch them.

[Back to features](/features) | [Pricing](/pricing) | [Documentation](https://emailmile.com/mcp-server)
`,
  'changelog': changelogMarkdown(),
};

/** Built from the same data as /changelog, so the two cannot drift apart. */
function changelogMarkdown() {
  const months = groupByMonth(CHANGELOG).map(month => {
    const lines = month.entries.map(entry => {
      const title = entry.href ? `[${entry.title}](${entry.href})` : entry.title;
      return `- **${title}** (${formatDay(entry.date)}): ${entry.description}`;
    });
    return `## ${month.label}\n\n${lines.join('\n')}`;
  });

  return `# Changelog | Emailmile

Features and improvements we have shipped, newest first. Emailmile is open source, so the full commit history is on GitHub: https://github.com/socialsynk-app/plunk/commits/next

${months.join('\n\n')}

[Pricing](/pricing) | [Documentation](https://emailmile.com)
`;
}

export {MARKDOWN_SLUGS, hasMarkdownVariant} from './markdown-slugs';
