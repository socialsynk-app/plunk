import {Button, Input, Label, Loader} from '@plunk/ui';
import type {AdminTotpSetup} from '@plunk/types';
import {ShieldCheck} from 'lucide-react';
import {useState, type FormEvent, type ReactNode} from 'react';
import useSWR from 'swr';

import {ApiError, api, login} from '../lib/api';

function Shell({title, children}: {title: string; children: ReactNode}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-neutral-700" aria-hidden />
          <h1 className="text-base font-semibold text-neutral-900">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}

function LoginForm({onDone}: {onDone: () => void}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const err = await login(email, password);
      if (err) setError(err);
      else onDone();
    } catch {
      setError('Could not reach the API');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title="Emailmile admin">
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </Shell>
  );
}

function CodeForm({onDone, setup}: {onDone: () => void; setup: boolean}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrol, setEnrol] = useState<AdminTotpSetup | null>(null);

  async function begin() {
    setError(null);
    try {
      setEnrol(await api.post<AdminTotpSetup>('/admin/2fa/setup'));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(setup ? '/admin/2fa/enable' : '/admin/2fa/verify', {code});
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell title={setup ? 'Set up two-factor' : 'Two-factor code'}>
      {setup && !enrol ? (
        <div className="space-y-4 text-sm text-neutral-600">
          <p>Admin access needs an authenticator app (TOTP). Start enrolment to get a key.</p>
          {error && <p role="alert" className="text-red-600">{error}</p>}
          <Button className="w-full" onClick={begin}>
            Start setup
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {enrol && (
            <div className="space-y-2 text-sm text-neutral-600">
              <p>Add this key to your authenticator app, then enter the 6 digit code.</p>
              <code className="block break-all rounded-md bg-neutral-100 p-2 text-xs text-neutral-900 select-all">{enrol.secret}</code>
              <a className="text-xs text-neutral-500 underline" href={enrol.otpauthUrl}>
                Open in authenticator
              </a>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="code">6 digit code</Label>
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
            {busy ? 'Checking…' : setup ? 'Enable and continue' : 'Verify'}
          </Button>
        </form>
      )}
    </Shell>
  );
}

export async function signOut() {
  try {
    await api.post('/admin/session/end');
    await api.post('/auth/logout');
  } finally {
    window.location.assign('/');
  }
}

/** Gate: sign in, admin check, two-factor. Renders children only for a fully verified admin. */
export function AuthGate({children}: {children: (me: {email: string}) => ReactNode}) {
  const {data: me, error, isLoading, mutate} = useSWR('admin-me', () => api.me(), {revalidateOnFocus: true, shouldRetryOnError: false});

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Loader />
      </main>
    );
  }
  if (error instanceof ApiError && error.status === 401) return <LoginForm onDone={() => void mutate()} />;
  if (error || !me) {
    return (
      <Shell title="Cannot load">
        <p className="text-sm text-neutral-600">{error?.message ?? 'Unexpected response from the API.'}</p>
        <Button className="mt-4" variant="outline" onClick={() => void mutate()}>
          Retry
        </Button>
      </Shell>
    );
  }
  if (!me.isAdmin) {
    return (
      <Shell title="Not authorized">
        <p className="text-sm text-neutral-600">{me.email} does not have admin access.</p>
        <Button className="mt-4" variant="outline" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Shell>
    );
  }
  if (me.twoFactorRequired && !me.sessionVerified) {
    return <CodeForm setup={!me.totpEnabled} onDone={() => void mutate()} />;
  }
  return <>{children(me)}</>;
}
