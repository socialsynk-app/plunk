import {Button, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Textarea} from '@plunk/ui';
import type {AdminAskAnswer} from '@plunk/types';
import {Sparkles} from 'lucide-react';
import {useState} from 'react';

import {ApiError, api} from '../lib/api';

const EXAMPLES = ['How did delivery go overnight?', 'Which domains are blocklisted?', 'Why is Outlook deferring?', 'What is 550 5.7.1?'];

type Turn = {q: string; a?: AdminAskAnswer; error?: string; notConfigured?: boolean};

/** Ask about delivery in plain language. Every answer lists the queries it ran. */
export function AskDrawer({open, onOpenChange}: {open: boolean; onOpenChange: (o: boolean) => void}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (text.length < 3 || busy) return;
    setBusy(true);
    setQ('');
    try {
      const a = await api.post<AdminAskAnswer>('/admin/ask', {question: text});
      setTurns(t => [{q: text, a}, ...t]);
    } catch (e) {
      const notConfigured = e instanceof ApiError && e.status === 503;
      setTurns(t => [{q: text, error: notConfigured ? undefined : (e as Error).message, notConfigured}, ...t]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Ask about delivery</SheetTitle>
          <SheetDescription>Answers come from your own delivery data.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          <form
            onSubmit={e => {
              e.preventDefault();
              void ask(q);
            }}
            className="space-y-2"
          >
            <label htmlFor="ask-q" className="text-sm font-medium">
              Your question
            </label>
            <Textarea
              id="ask-q"
              value={q}
              maxLength={1000}
              rows={3}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void ask(q);
              }}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-neutral-500">Ctrl or ⌘ + Enter to send</span>
              <Button type="submit" size="sm" disabled={busy || q.trim().length < 3}>
                {busy ? 'Thinking…' : 'Ask'}
              </Button>
            </div>
          </form>
          <div className="flex flex-wrap gap-2" aria-label="Example questions">
            {EXAMPLES.map(x => (
              <button key={x} type="button" disabled={busy} onClick={() => void ask(x)} className="rounded-full border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {x}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="space-y-4">
            {turns.map((t, i) => (
              <div key={i} className="rounded-lg border border-neutral-200 p-3">
                <p className="text-sm font-medium">{t.q}</p>
                {t.a && (
                  <>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-800">{t.a.answer}</p>
                    {t.a.sources.length > 0 && (
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer text-neutral-600">How this was answered</summary>
                        <ul className="mt-1 space-y-1">
                          {t.a.sources.map((s, j) => (
                            <li key={j}>
                              <span className="font-mono font-medium">{s.tool}</span>
                              <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-neutral-50 p-1.5 font-mono text-[11px]">{JSON.stringify(s.input, null, 1)}</pre>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
                {t.notConfigured && <p className="mt-2 text-sm text-neutral-700">The assistant is not set up on this server yet. An administrator needs to add an Anthropic API key (ANTHROPIC_API_KEY) to the API settings. Everything else in the portal works without it.</p>}
                {t.error && <p role="alert" className="mt-2 text-sm text-red-700">{t.error}</p>}
              </div>
            ))}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AskButton({onClick}: {onClick: () => void}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Sparkles className="h-4 w-4" aria-hidden />
      Ask
    </button>
  );
}
