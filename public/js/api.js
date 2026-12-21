import { t, errMsg } from './i18n.js';

const TOKEN_KEY = 'kayan_lib_token';
const USER_KEY = 'kayan_lib_user';

export const PAYMENT_METHOD_CODES = ['CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'];

export function getPaymentMethodOptions() {
  return PAYMENT_METHOD_CODES.map(code => [code, t(`pm_${code}`)]);
}

export function getToken() { return sessionStorage.getItem(TOKEN_KEY) || ''; }
export function getUser() {
  try { return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}
export function setSession(token, user) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export async function api(path, { method, body, key } = {}) {
  const m = method || (body !== undefined ? 'POST' : 'GET');
  const headers = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key) headers['idempotency-key'] = key;

  let res;
  try {
    res = await fetch(`/api/v1/${path}`, {
      method: m,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(t('err_NETWORK'));
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = json?.error?.code || 'INTERNAL_ERROR';
    const err = new Error(errMsg(code));
    err.code = code;
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function downloadCsv(path, filename) {
  const res = await fetch(`/api/v1/${path}`, {
    headers: { authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) throw new Error(t('err_GENERIC'));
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
