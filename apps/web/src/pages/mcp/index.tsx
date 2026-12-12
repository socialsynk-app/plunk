import {Card, CardContent, CardDescription, CardHeader, CardTitle} from '@plunk/ui';
import {ExternalLink} from 'lucide-react';
import {NextSeo} from 'next-seo';
import Link from 'next/link';

import {DashboardLayout} from '../../components/DashboardLayout';
import {CodeTabs} from '../../components/onboarding/CodeTabs';
import {WIKI_URI} from '../../lib/constants';
import {useActiveProject} from '../../lib/contexts/ActiveProjectProvider';

/** What an agent can do once connected, grouped the way the MCP server's tools are. */
const CAPABILITIES: {title: string; body: string}[] = [
  {title: 'Transactional email', body: 'Send, schedule, reschedule or cancel an email, and look up its status.'},
  {title: 'Contacts', body: 'Create, update, find, subscribe, unsubscribe and delete contacts.'},
  {title: 'Segments and templates', body: 'List and create segments and templates.'},
  {title: 'Campaigns', body: 'Draft a campaign, send a test, send or cancel it, and read its stats.'},
  {title: 'Workflows', body: 'Build a workflow step by step, turn it on or off, and inspect its runs.'},
  {title: 'Domains and events', body: 'Check a domain’s DNS records, verify an address and track events.'},
];

export default function McpPage() {
  const {activeProject} = useActiveProject();

  // Secret keys are shown once, when they are created, so the snippet stays a placeholder.
  const secret = 'sk_your_secret_key';

  const snippets = [
    {
      id: 'claude-code',
      label: 'Claude Code',
      code: JSON.stringify(
        {
          mcpServers: {
            emailmile: {
              type: 'http',
              url: 'https://mcp.emailmile.com/mcp',
              headers: {Authorization: `Bearer ${secret}`},
            },
          },
        },
        null,
        2,
      ),
    },
  ];

  return (
    <>
      <NextSeo title="MCP" />
      <DashboardLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900">MCP</h1>
            <p className="mt-2 text-sm text-neutral-500">
              Connect Claude, Cursor or any MCP client to {activeProject?.name ?? 'this project'}.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Connect an agent</CardTitle>
              <CardDescription>
                Add the Emailmile MCP URL to your client. There is no package to install. The secret key selects this project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-neutral-700">
                Create a key in{' '}
                <Link href="/settings?tab=general#api-keys" className="font-medium text-neutral-900 underline">
                  Settings → General → API keys
                </Link>
                , then paste it in place of <span className="font-mono">sk_your_secret_key</span>. The key is shown
                only once.
              </p>
              <div className="overflow-hidden rounded-lg border border-neutral-200">
                <CodeTabs snippets={snippets} />
              </div>
              <p className="text-xs text-neutral-500">
                Anyone with the key can send mail as this project. Before any send the agent asks you to confirm. Use
                read-only if the agent should only look.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>What the agent can do</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                {CAPABILITIES.map(item => (
                  <div key={item.title}>
                    <dt className="text-sm font-medium text-neutral-900">{item.title}</dt>
                    <dd className="mt-1 text-sm text-neutral-500">{item.body}</dd>
                  </div>
                ))}
              </dl>
              <a
                href={`${WIKI_URI}/mcp-server`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-neutral-900 hover:underline"
              >
                Full setup guide
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    </>
  );
}
