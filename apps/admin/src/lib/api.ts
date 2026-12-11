import type {AdminMe} from '@plunk/types';

export const API_URI = process.env.NEXT_PUBLIC_API_URI || 'http://localhost:8080';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    /** details.reason from the API, for example 2fa_required */
    public readonly reason?: string,
  ) {
    super(message);
  }
}

type Params = object;

export function withQuery(path: string, params?: Params): string {
  if (!params) return path;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: {error?: {message?: string; code?: string; details?: {reason?: string}; reason?: string}; message?: string; data?: unknown} | null = null;
  try {
    body = await res.json();
  } catch {
    /* not json */
  }
  const e = body?.error;
  const message =
    (typeof e === 'object' && e?.message) || (typeof body?.data === 'string' ? body.data : '') || body?.message || res.statusText || 'Request failed';
  return new ApiError(res.status, message, e?.code, e?.details?.reason ?? e?.reason);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(API_URI + path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return {} as T;
  const json = (await res.json()) as {success?: boolean; data?: T};
  return json.data as T;
}

/** Typed client over the /admin contract in @plunk/types. Responses are `{success, data}`; this returns `data`. */
export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', withQuery(path, params)),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
  /** Plain text/HTML, for the invoice preview. */
  text: async (path: string): Promise<string> => {
    const res = await fetch(API_URI + path, {credentials: 'include'});
    if (!res.ok) throw await parseError(res);
    return res.text();
  },
  me: () => request<AdminMe>('GET', '/admin/me'),
};

/** Password sign in through the existing /auth/login. Resolves to an error message, or null on success. */
export async function login(email: string, password: string): Promise<string | null> {
  const res = await fetch(`${API_URI}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, password}),
  });
  let json: {success?: boolean | string; data?: unknown; error?: {message?: string}} = {};
  try {
    json = await res.json();
  } catch {
    /* ignore */
  }
  if (json.success === true) return null;
  if (typeof json.data === 'string') return json.data;
  return json.error?.message ?? 'Sign in failed';
}
