import { NextRequest, NextResponse } from 'next/server';

const getBackendBase = () => {
  const apiPort = process.env.API_PORT || '3001';
  return process.env.BACKEND_URL || `http://127.0.0.1:${apiPort}`;
};

async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const targetUrl = new URL(`/api/v1/${path.join('/')}`, getBackendBase());
  targetUrl.search = req.nextUrl.search;

  const headers = new Headers();
  const auth = req.headers.get('authorization');
  const idem = req.headers.get('idempotency-key');
  const ct = req.headers.get('content-type');
  if (auth) headers.set('authorization', auth);
  if (idem) headers.set('idempotency-key', idem);
  if (ct) headers.set('content-type', ct);

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;

  const res = await fetch(targetUrl.toString(), {
    method: req.method,
    headers,
    body,
    cache: 'no-store',
  });

  const outHeaders = new Headers();
  const resCt = res.headers.get('content-type');
  const resDisp = res.headers.get('content-disposition');
  if (resCt) outHeaders.set('content-type', resCt);
  if (resDisp) outHeaders.set('content-disposition', resDisp);
  outHeaders.set('cache-control', 'no-store');

  const buf = await res.arrayBuffer();
  return new NextResponse(buf, { status: res.status, headers: outHeaders });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
