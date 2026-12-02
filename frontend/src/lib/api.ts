/**
 * Thin fetch wrapper for the /api/v1 REST API.
 * - The session lives in an HTTP-only cookie; nothing sensitive is stored in localStorage.
 * - The CSRF token is held in memory and sent as X-CSRF-Token on state-changing requests.
 */
const BASE = '/api/v1';
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: { fields?: Record<string, string> } & Record<string, unknown>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: ApiErrorBody['details'],
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get fields(): Record<string, string> {
    return this.details?.fields ?? {};
  }
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

let csrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

async function ensureCsrf(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  csrfPromise ??= fetch(`${BASE}/auth/csrf`, { credentials: 'same-origin' })
    .then((r) => r.json() as Promise<{ data: { csrfToken: string } }>)
    .then((b) => (csrfToken = b.data.csrfToken))
    .finally(() => {
      csrfPromise = null;
    });
  return csrfPromise;
}

export type Query = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

export function buildQuery(params?: Query) {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (UNSAFE.has(method)) headers['X-CSRF-Token'] = await ensureCsrf();

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  if (res.status === 204) return undefined as T;
  const payload = (await res.json().catch(() => null)) as { error?: ApiErrorBody } | null;
  if (!res.ok) {
    const err: ApiErrorBody = payload?.error ?? { code: 'HTTP_ERROR', message: `Request failed (${res.status}).` };
    if (err.code === 'CSRF_INVALID' && retry) {
      await ensureCsrf(true);
      return request<T>(method, path, body, false);
    }
    throw new ApiError(res.status, err.code, err.message, err.details);
  }
  return payload as T;
}

export const api = {
  /** Returns the full envelope ({ data, meta }) — use for paginated lists. */
  page: <T>(path: string, params?: Query) => request<Paginated<T>>('GET', path + buildQuery(params)),
  get: async <T>(path: string, params?: Query) => (await request<{ data: T }>('GET', path + buildQuery(params))).data,
  post: async <T>(path: string, body?: unknown) => (await request<{ data: T } | undefined>('POST', path, body ?? {}))?.data as T,
  patch: async <T>(path: string, body?: unknown) => (await request<{ data: T } | undefined>('PATCH', path, body ?? {}))?.data as T,
  put: async <T>(path: string, body?: unknown) => (await request<{ data: T } | undefined>('PUT', path, body ?? {}))?.data as T,
  delete: async <T>(path: string) => (await request<{ data: T } | undefined>('DELETE', path))?.data as T,
  /** URL for downloads opened by the browser (the session cookie is sent automatically). */
  url: (path: string, params?: Query) => `${BASE}${path}${buildQuery(params)}`,
  /** POSTs JSON and saves the binary response (e.g. a generated PDF) as a file. */
  download: async (path: string, body: unknown, fallbackName: string) => {
    const send = async (token: string) =>
      fetch(`${BASE}${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify(body),
      });
    let res: Response;
    try {
      res = await send(await ensureCsrf());
      if (res.status === 403 && (await res.clone().json().catch(() => null))?.error?.code === 'CSRF_INVALID') {
        res = await send(await ensureCsrf(true));
      }
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
    }
    if (!res.ok) {
      const err = ((await res.json().catch(() => null)) as { error?: ApiErrorBody } | null)?.error;
      throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${res.status}).`, err?.details);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
    const href = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return name;
  },
};
