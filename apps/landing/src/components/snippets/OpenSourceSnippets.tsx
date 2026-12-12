import {Activity, Cloud, GitBranch, Server, ShieldCheck} from 'lucide-react';
import React from 'react';

import {SnippetRow, StatusPill, UICard} from './fragments';
import {SnippetTile} from './SnippetTile';

/**
 * The open-source page's graphics: one public codebase, and what we run for
 * you on top of it.
 */

/** The hero: one public codebase, run for you. */
export function OpenSourceSnippet() {
  return (
    <SnippetTile className={'min-h-[26rem] sm:px-12'}>
      <UICard className={'w-full max-w-sm'}>
        <div className={'p-4'}>
          <SnippetRow
            icon={GitBranch}
            label={'socialsynk-app/plunk'}
            title={'One codebase'}
            trailing={<StatusPill>AGPL-3.0</StatusPill>}
          />
        </div>
        <div className={'divide-y divide-neutral-100 border-t border-neutral-100'}>
          <div className={'p-4'}>
            <SnippetRow
              icon={Cloud}
              label={'Emailmile Cloud'}
              title={'Managed for you'}
              trailing={<StatusPill tone={'ok'}>Live</StatusPill>}
            />
          </div>
          <div className={'p-4'}>
            <SnippetRow icon={Server} label={'Sending'} title={'Warmed IPs, split by stream'} />
          </div>
        </div>
      </UICard>
    </SnippetTile>
  );
}

/** The three products a list of open-source tools usually splits across separate projects. */
export function OneProductFragment() {
  const parts = ['Transactional email API', 'Campaigns and newsletters', 'Event-triggered workflows'];

  return (
    <UICard className={'w-full max-w-xs divide-y divide-neutral-100'}>
      {parts.map(part => (
        <div key={part} className={'flex items-center justify-between gap-4 px-4 py-3'}>
          <span className={'text-ui text-neutral-700'}>{part}</span>
          <StatusPill tone={'ok'}>Included</StatusPill>
        </div>
      ))}
    </UICard>
  );
}

/** The repository, described by facts that do not drift. */
export function RepositoryFragment() {
  const rows = [
    {label: 'License', value: 'AGPL-3.0'},
    {label: 'Language', value: 'TypeScript'},
    {label: 'License fee', value: 'None'},
  ];

  return (
    <UICard className={'w-full max-w-xs'}>
      <div className={'p-4'}>
        <SnippetRow icon={GitBranch} label={'GitHub'} title={'socialsynk-app/plunk'} />
      </div>
      <div className={'divide-y divide-neutral-100 border-t border-neutral-100'}>
        {rows.map(row => (
          <div key={row.label} className={'flex items-center justify-between gap-4 px-4 py-3'}>
            <span className={'text-ui text-neutral-700'}>{row.label}</span>
            <span className={'text-label text-neutral-500'}>{row.value}</span>
          </div>
        ))}
      </div>
    </UICard>
  );
}

/** What we operate so a team using the open-source code does not have to. */
export function ManagedFragment() {
  const parts = [
    {icon: Server, name: 'Servers and upgrades'},
    {icon: Activity, name: 'IP warmup and reputation'},
    {icon: ShieldCheck, name: 'Backups and monitoring'},
  ];

  return (
    <UICard className={'w-full max-w-xs divide-y divide-neutral-100'}>
      {parts.map(part => (
        <div key={part.name} className={'flex items-center justify-between gap-4 px-4 py-3'}>
          <span className={'flex items-center gap-2 text-ui text-neutral-700'}>
            <part.icon className={'h-4 w-4 text-neutral-500'} aria-hidden />
            {part.name}
          </span>
          <StatusPill tone={'ok'}>Handled</StatusPill>
        </div>
      ))}
    </UICard>
  );
}
