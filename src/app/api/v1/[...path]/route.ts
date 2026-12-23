import { NextRequest, NextResponse } from 'next/server';
import { handleApiRequest } from '@/lib/next-backend.js';

async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const result = await handleApiRequest(req, path);
  const headers = new Headers({
    'content-type': result.pdf ? 'application/pdf' : result.csv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
  });
  if (result.setCookie) headers.append('set-cookie', result.setCookie);
  if (result.csv) headers.set('content-disposition', `attachment; filename="${result.filename}"`);
  if (result.pdf) headers.set('content-disposition', `attachment; filename="${result.filename}"`);
  if (result.pdf) return new NextResponse(new Uint8Array(result.body), { status: result.status, headers });
  return new NextResponse(result.csv ? String(result.body) : JSON.stringify(result.body), { status: result.status, headers });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
