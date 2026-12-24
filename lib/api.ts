// Small helpers shared by the API routes.
import { NextResponse } from 'next/server';

/** A JSON answer that is never kept in a cache: it is about this person and this moment. */
export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

/** The body of a failure, with the field it concerns when it is one field. */
export function bad(error: string, status = 400, field?: string): NextResponse {
  return json(field ? { error, field } : { error }, status);
}

/** The JSON body of a request as a plain object. Anything oversized or not an object reads as empty. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const text = await request.text();
    if (text.length > 2_000_000) return {};
    const data: unknown = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const text = (value: unknown, max = 200): string => (typeof value === 'string' ? value.slice(0, max) : '');
export const bool = (value: unknown): boolean => value === true || value === 'true' || value === 1;
export const num = (value: unknown): number => {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return Number.isFinite(n) ? n : 0;
};
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
