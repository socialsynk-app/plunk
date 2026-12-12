# Emailmile MCP server

The [Model Context Protocol](https://modelcontextprotocol.io) server for
[Emailmile](https://emailmile.com). It lets an AI agent send transactional email, manage contacts and
segments, draft and send campaigns, and build automation workflows in an Emailmile project.

This is not a published npm package. The program lives in this directory and is started on the Emailmile
host. Customers connect to its URL. `npx` would download upstream Plunk's package, which talks to a
different API.

## Setup

You need a **secret key** (`sk_emailmile_…`). Create one in your project's **Settings → General → API keys** in the
Emailmile dashboard. It's shown once, so copy it straight into your client's config. Give it only the
[permissions](#permissions) the tools you use need.

```json
{
  "mcpServers": {
    "emailmile": {
      "type": "http",
      "url": "https://mcp.emailmile.com/mcp",
      "headers": { "Authorization": "Bearer sk_your_key" }
    }
  }
}
```

## Configuration

| Variable                        | Required | Description                                                                                                |
| ------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `EMAILMILE_API_KEY`                 | yes      | Your project's secret key (`sk_emailmile_…`, or `sk_…` for keys from before multiple keys).                     |
| `EMAILMILE_API_URL`                 | no       | API base URL. Defaults to the hosted API.                                                                    |
| `EMAILMILE_PUBLIC_KEY`              | no       | Public key (`pk_…`). Lets `emailmile_track_event` use the tracking endpoint directly — see below.                 |
| `EMAILMILE_READ_ONLY`               | no       | `true` registers only read-only tools. Nothing can be created, changed, sent, or deleted.                     |
| `EMAILMILE_ALLOW_UNCONFIRMED_SENDS` | no       | `true` skips the confirmation prompt before sends. For headless automation only.                             |
| `EMAILMILE_MCP_API_KEY`             | no       | Takes precedence over `EMAILMILE_API_KEY`. Use it if `EMAILMILE_API_KEY` is already taken in your environment.        |
| `EMAILMILE_MCP_API_URL`             | no       | Takes precedence over `EMAILMILE_API_URL`, for the same reason.                                                  |
| `EMAILMILE_API_KEY_<NAME>`          | no       | A named project's secret key. Set one per project to use several at once — see below.                        |
| `EMAILMILE_PUBLIC_KEY_<NAME>`       | no       | That project's public key.                                                                                   |

Flags `--read-only` and `--api-url=<url>` do the same as their environment variables and win over them.

> **Note on `EMAILMILE_API_KEY`:** if that name is already set in your environment for something else, set
> `EMAILMILE_MCP_API_KEY` instead so the agent talks to the project you mean.

### Several projects

To give one agent access to more than one project, set a key per project with the project's name as a
suffix instead of `EMAILMILE_API_KEY`:

Add one client entry per project, each with that project's secret key as the bearer.

Every tool then takes a required `project` argument (`acme` or `side_project` here), so each call says
which project it acts on — there is no "current project" the agent could lose track of. Confirmation
prompts name the project too.

- `EMAILMILE_PUBLIC_KEY_<NAME>` sets that project's public key, just like `EMAILMILE_PUBLIC_KEY` does for a single one.
- Names may use letters, digits and underscores, and are lowercased.
- Once a named key is set, a plain `EMAILMILE_API_KEY` is ignored, so a key inherited from the environment
  cannot slip in as an extra project. `EMAILMILE_MCP_API_KEY` and `EMAILMILE_PUBLIC_KEY` cannot be
  combined with named keys.
- All projects share one API URL and one read-only setting.

## Running over HTTP

Remote MCP clients (browser-based assistants, shared team setups) connect to a URL instead of spawning a
process. `--http` serves the same tools over the Streamable HTTP transport:

```bash
node dist/index.js --http --host=0.0.0.0 --port=3000 --api-url=https://api.emailmile.com
# listening on http://0.0.0.0:3000/mcp
```

Each request carries the project's secret key as `Authorization: Bearer sk_…`; the server reads it per
request and stores nothing, so one endpoint can serve any number of projects and needs no
`EMAILMILE_API_KEY` of its own. A request without a secret key gets `401`. `GET /health` answers `200` without a
key, for container health checks.

```json
{
  "mcpServers": {
    "emailmile": {
      "type": "http",
      "url": "https://mcp.your-domain.com/mcp",
      "headers": { "Authorization": "Bearer sk_your_key" }
    }
  }
}
```

| Flag / variable                                  | Default     | Description                                                                                         |
| ------------------------------------------------ | ----------- | --------------------------------------------------------------------------------------------------- |
| `--port=<n>` / `EMAILMILE_MCP_PORT`                  | `3000`      | Port to listen on.                                                                                  |
| `--host=<addr>` / `EMAILMILE_MCP_HOST`               | `127.0.0.1` | Address to bind. Use `0.0.0.0` inside a container.                                                  |
| `--allowed-origins=<list>` / `EMAILMILE_MCP_ALLOWED_ORIGINS` | none | Comma-separated browser origins allowed to call the endpoint. A request with any other `Origin` is refused. |
| `--allow-unconfirmed-sends`                      | off         | Required alongside `EMAILMILE_ALLOW_UNCONFIRMED_SENDS=true`, which the server otherwise refuses to start with. |

`--api-url` and `--read-only` work as before. The endpoint speaks plain HTTP: put it behind a TLS reverse
proxy before exposing it beyond the machine, because the bearer key is sent on every request. Named
projects (`EMAILMILE_API_KEY_<NAME>`) and `EMAILMILE_PUBLIC_KEY` apply to stdio only. Over HTTP, send the key of
the project you want.

**Send confirmations need a 2026-07-28 client.** Over HTTP the server can only ask for confirmation by
answering the call with a prompt that the client shows and then retries, which is how the 2026-07-28
revision of MCP works. A client on an earlier revision cannot be prompted over stateless HTTP, so the
gated tools (`emailmile_send_campaign`, `emailmile_send_email` with several recipients, and the workflow tools
that ask before sending) return an error to it and send nothing. Every other tool works on both.
`EMAILMILE_ALLOW_UNCONFIRMED_SENDS=true` lifts the gate for every client of the endpoint at once, not just
yours, so the server starts with it only when `--allow-unconfirmed-sends` is passed too.

## Tools

Read-only tools (the only ones registered when `EMAILMILE_READ_ONLY=true`):

| Tool                             | Description                                             |
| -------------------------------- | ------------------------------------------------------- |
| `emailmile_list_contacts`            | Browse or search contacts, cursor-paginated             |
| `emailmile_get_contact`              | Fetch one contact by ID **or email address**            |
| `emailmile_get_email`                | Look up one email's status and when it sends            |
| `emailmile_verify_email`             | Check whether an address is deliverable                 |
| `emailmile_list_templates`           | List reusable email templates                           |
| `emailmile_list_campaigns`           | List campaigns and their status                         |
| `emailmile_get_campaign`             | Fetch one campaign in full, including its audience size |
| `emailmile_get_campaign_stats`       | Opens, clicks, bounces and rates for one campaign       |
| `emailmile_list_segments`            | List audience segments                                  |
| `emailmile_list_domains`             | List sender domains and whether each is verified        |
| `emailmile_check_domain`             | Re-check a domain's DNS verification status             |
| `emailmile_list_workflows`           | List automation workflows and whether each is enabled   |
| `emailmile_get_workflow`             | Fetch one workflow with its steps and transitions       |
| `emailmile_check_workflow`           | Outline a workflow and what would fail at run time      |
| `emailmile_list_workflow_fields`     | Fields a workflow condition can test                    |
| `emailmile_list_workflow_executions` | List the runs of one workflow and their status          |
| `emailmile_get_workflow_execution`   | One run step by step, with outputs and errors           |

Writing tools:

| Tool                               | Description                                               |
| ---------------------------------- | --------------------------------------------------------- |
| `emailmile_create_contact`             | Create or update a contact (upsert)                       |
| `emailmile_update_contact`             | Change a contact's email or custom data                   |
| `emailmile_subscribe_contact`          | Re-subscribe an existing contact, by email or ID          |
| `emailmile_unsubscribe_contact`        | Opt a contact out of marketing email, by email or ID      |
| `emailmile_delete_contact`             | Permanently delete a contact *(destructive)*              |
| `emailmile_send_email`                 | Send a transactional email, now, scheduled or throttled   |
| `emailmile_reschedule_email`           | Move a scheduled transactional email to another time      |
| `emailmile_cancel_email`               | Cancel a scheduled transactional email *(destructive)*    |
| `emailmile_track_event`                | Record an event, which can trigger automation workflows   |
| `emailmile_create_template`            | Create a reusable template                                |
| `emailmile_create_campaign`            | Create a campaign as a draft                              |
| `emailmile_test_campaign`              | Send one copy of a campaign to a project member           |
| `emailmile_send_campaign`              | Send or schedule a campaign *(destructive, irreversible)* |
| `emailmile_cancel_campaign`            | Stop a scheduled or in-flight campaign *(destructive)*    |
| `emailmile_create_segment`             | Create an audience segment                                |
| `emailmile_create_workflow`            | Create a workflow, disabled, triggered by an event        |
| `emailmile_update_workflow`            | Rename, change the trigger event, re-entry or throttle    |
| `emailmile_duplicate_workflow`         | Copy a workflow, disabled, e.g. for another language      |
| `emailmile_delete_workflow`            | Delete a disabled workflow *(destructive)*                |
| `emailmile_add_workflow_step`          | Add any step type, appended, on a branch, or in between   |
| `emailmile_add_workflow_steps`         | Build a whole sequence, branches included, in one call    |
| `emailmile_update_workflow_step`       | Change a step's settings or template                      |
| `emailmile_delete_workflow_step`       | Remove a step, reconnecting around it *(destructive)*     |
| `emailmile_connect_workflow_steps`     | Connect two steps, or a condition branch to a step        |
| `emailmile_disconnect_workflow_steps`  | Remove a connection *(destructive)*                       |
| `emailmile_set_workflow_enabled`       | Enable or disable a workflow                              |
| `emailmile_start_workflow_execution`   | Run a workflow for one contact now                        |
| `emailmile_cancel_workflow_executions` | Cancel one run or all runs in progress *(destructive)*    |

### Permissions

A full-access key works with every tool. A custom key only needs what its tools use; a tool whose key
lacks a permission returns the API's message, such as "This API key needs campaigns: write." Write
includes read.

| Tools                                                                                                                                    | Permission                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `emailmile_list_contacts`, `emailmile_get_contact`                                                                                               | `contacts: read`                                               |
| `emailmile_create_contact`, `emailmile_update_contact`, `emailmile_subscribe_contact`, `emailmile_unsubscribe_contact`, `emailmile_delete_contact`         | `contacts: write`                                              |
| `emailmile_get_email`                                                                                                                        | `emails: read`                                                 |
| `emailmile_send_email`, `emailmile_reschedule_email`, `emailmile_cancel_email`                                                                       | `emails: write` (`emailmile_send_email` with `subscribed` also needs `contacts: write`) |
| `emailmile_verify_email`                                                                                                                     | Any secret key                                                 |
| `emailmile_track_event`                                                                                                                      | `contacts: write` and `events: write` (none with `EMAILMILE_PUBLIC_KEY`) |
| `emailmile_list_templates`                                                                                                                   | `templates: read`                                              |
| `emailmile_create_template`                                                                                                                  | `templates: write`                                             |
| `emailmile_list_campaigns`, `emailmile_get_campaign`, `emailmile_get_campaign_stats`                                                                 | `campaigns: read`                                              |
| `emailmile_create_campaign`, `emailmile_send_campaign`, `emailmile_cancel_campaign`                                                                  | `campaigns: write`                                             |
| `emailmile_test_campaign`                                                                                                                    | `campaigns: write` and `emails: write`                         |
| `emailmile_list_segments`                                                                                                                    | `segments: read`                                               |
| `emailmile_create_segment`                                                                                                                   | `segments: write`                                              |
| `emailmile_list_domains`, `emailmile_check_domain`                                                                                               | `domains: read`                                                |
| `emailmile_list_workflows`, `emailmile_get_workflow`, `emailmile_check_workflow`, `emailmile_list_workflow_fields`, `emailmile_list_workflow_executions`, `emailmile_get_workflow_execution` | `workflows: read`                                              |
| The other workflow tools                                                                                                                 | `workflows: write` (`emailmile_start_workflow_execution` by email also needs `contacts: read`) |

A key limited to some sending domains also limits the tools: sends, campaigns, templates and workflow
email steps can only use senders on those domains.

### Building workflows

The workflow tools cover every step type the dashboard builder offers — `SEND_EMAIL`, `DELAY`,
`WAIT_FOR_EVENT`, `CONDITION` (yes/no or multi-branch), `UPDATE_CONTACT`, `WEBHOOK` and `EXIT` — so an
agent can build and edit a branching workflow without opening the builder.

- Steps are placed with `after` (a step ID) and, after a condition, `branch`. Without `after` a step goes
  after the one step that leads nowhere yet (a condition's unconnected branches do not count); when
  there are several, the tool refuses and lists the open positions instead of guessing. A position
  that already leads somewhere gets the new step inserted in between.
- `emailmile_delete_workflow_step` reconnects the flow around the step by default. Removing a condition
  requires choosing `downstream`: `detach` keeps the steps below it, `delete` removes them too.
- The API stores step settings without validating them, and only the executor parses them, so a bad
  setting would surface as a failed run for a real contact. The tools validate settings against the
  same rules first, including condition fields the executor cannot resolve.
- `emailmile_check_workflow` prints the flow as numbered lines in the order a contact walks it and lists
  problems; `emailmile_set_workflow_enabled` refuses to enable a workflow while any are errors.

### Addressing contacts by email

`emailmile_get_contact`, `emailmile_subscribe_contact` and `emailmile_unsubscribe_contact` all take either `id` or
`email`. Passing `email` resolves it to the contact for you, matching exactly and case-insensitively,
so an agent handed "unsubscribe ada@example.com" does it in one call instead of searching first and
guessing which row to patch.

### Managing domains

Adding and removing sender domains is deliberately **not** exposed. Those endpoints skip the
admin-role check when called with an API key, so a tool would hand an agent authority that a non-admin
member of the same project does not have. Use the Emailmile dashboard for those; the tools here only read.

## Safety

A full-access secret key can do anything the API allows in its project, so this server adds its own guardrails:

- **Sends require human confirmation.** `emailmile_send_campaign`, and `emailmile_send_email` with more than
  one recipient, ask you to confirm before anything goes out, and the prompt tells you how many people
  will receive it. Enabling a workflow that has email steps with `emailmile_set_workflow_enabled` asks too,
  and names the trigger event. So do changing the trigger of an enabled workflow that sends email and
  starting one for a contact with `emailmile_start_workflow_execution`. Confirmation is not a tool argument, so the model cannot grant it to itself.
  Clients that cannot show a prompt cannot send — set `EMAILMILE_ALLOW_UNCONFIRMED_SENDS=true` if you are
  running headless and accept that.
- **Read-only mode is enforced by registration**, not by convention. With `EMAILMILE_READ_ONLY=true` the
  mutating tools are never registered, so they cannot be called even by name.
- **Billing, project deletion, team members and API keys are unreachable.** Those endpoints require a
  dashboard session, not an API key, so no tool here can touch them.

The narrowest guardrail is the key itself: give the agent a custom key with only the permissions it
needs (read access alone, for a reporting agent) and limit its sending domains. Use a separate Emailmile
project for anything you would not want an agent to change, and revoke the key in the dashboard if you
stop trusting a machine that held it.

## Event tracking and the two key types

Emailmile's `/v1/track` endpoint requires the **public** key, and it is the only endpoint that does.
Without `EMAILMILE_PUBLIC_KEY`, `emailmile_track_event` gets the same result with the secret key by upserting
the contact first and then recording the event against it. Both paths create the contact if it does
not exist. Setting `EMAILMILE_PUBLIC_KEY` just makes it one request instead of two.

## Development

```bash
yarn workspace @plunk/mcp build
yarn vitest run apps/mcp

# Explore the server interactively
EMAILMILE_API_KEY=sk_… npx @modelcontextprotocol/inspector node apps/mcp/dist/index.js
```

## License

AGPL-3.0-only, same as the rest of Emailmile.
