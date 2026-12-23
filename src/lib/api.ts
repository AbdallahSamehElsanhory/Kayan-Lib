import { errorText, getStoredLang, type Lang } from './i18n';

const USER_KEY = 'kayan_lib_user';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: 'OWNER' | 'STAFF' | 'TEACHER';
  teacherId: string | null;
}

export const PAYMENT_METHOD_CODES = ['CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'] as const;

export function getToken(): string {
  // Compatibility accessor only. Authentication is delivered by the HttpOnly kayan_session cookie.
  return '';
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setSession(_token: string, user: AuthUser): void {
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  sessionStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; key?: string; lang?: Lang } = {}
): Promise<{ data: T; meta?: Record<string, any> }> {
  const m = opts.method || (opts.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.key) headers['idempotency-key'] = opts.key;
  const lang = opts.lang || getStoredLang();

  let res: Response;
  try {
    res = await fetch(`/api/v1/${path}`, {
      method: m,
      headers,
      credentials: 'same-origin',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(errorText(lang, 'NETWORK'), 'NETWORK', 0);
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = json?.error?.code || 'INTERNAL_ERROR';
    throw new ApiError(errorText(lang, code), code, res.status);
  }
  return json;
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const res = await fetch(`/api/v1/${path}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error(errorText(getStoredLang(), 'GENERIC'));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadPdf(path: string, filename: string): Promise<void> {
  const res = await fetch(`/api/v1/${path}`, { credentials: 'same-origin' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const code = body?.error?.code || 'GENERIC';
    throw new ApiError(errorText(getStoredLang(), code), code, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function fmtMoney(v: string | number | null | undefined, currencyLabel: string): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return `0.00 ${currencyLabel}`;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyLabel}`;
}

export function fmtDate(v: string | null | undefined, lang: Lang): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Africa/Cairo',
  });
}

export function fmtDateTime(v: string | null | undefined, lang: Lang): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
}
