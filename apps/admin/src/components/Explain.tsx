import type {AdminExplainResult, ProviderGroupKey} from '@plunk/types';
import {providerGroup} from '@plunk/shared/provider-groups';

import {useApi} from '../lib/hooks';

/** Plain-language meaning, likely cause and fix for one bounce or deferral code. Loads when mounted. */
export function ExplainPanel({code, response, provider}: {code?: string | null; response?: string | null; provider?: string | null}) {
  const group = provider ? (providerGroup(provider) as ProviderGroupKey) : undefined;
  const {data, error, isLoading} = useApi<AdminExplainResult>('/admin/deliverability/explain', {
    code: code ?? undefined,
    response: response ?? undefined,
    provider: group,
  });
  if (isLoading) return <p className="text-xs text-neutral-500">Looking up this code…</p>;
  if (error) return <p className="text-xs text-red-700">Could not load the explanation: {error.message}</p>;
  const m = data?.matched;
  if (!m) return <p className="text-xs text-neutral-600">No explanation on file for this code. The raw response is the best clue{response ? `: ${response}` : '.'}</p>;
  return (
    <dl className="grid gap-1 text-xs text-neutral-700 sm:grid-cols-[8rem_1fr]">
      <dt className="font-medium">What it means</dt>
      <dd>
        <strong>{m.title}.</strong> {m.explanation}
      </dd>
      <dt className="font-medium">Likely cause</dt>
      <dd>{m.likelyCause}</dd>
      <dt className="font-medium">What to do</dt>
      <dd>{m.fix}</dd>
    </dl>
  );
}
