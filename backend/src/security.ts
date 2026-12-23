import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

export const SESSION_HEADER = 'x-session-id';
export const SESSION_COOKIE = 'sumiss_session';
const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{16,128}$/;

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_REGEX.test(value);
}

/**
 * Resolves an isolated per-visitor session ID from header or cookie.
 * If missing or invalid, mints a brand-new random UUID so callers can never
 * read or mutate another visitor's data or fall back to a shared bucket.
 */
export function resolveSessionId(req: Request, res: Response): string {
  const headerVal = req.headers[SESSION_HEADER];
  const headerId = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (isValidSessionId(headerId)) {
    res.setHeader(SESSION_HEADER, headerId);
    return headerId;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieId = cookies[SESSION_COOKIE];
  if (isValidSessionId(cookieId)) {
    res.setHeader(SESSION_HEADER, cookieId);
    return cookieId;
  }

  const freshId = randomUUID();
  const isProd = process.env.NODE_ENV === 'production';
  res.setHeader(SESSION_HEADER, freshId);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${freshId}; Path=/; HttpOnly; Max-Age=86400; SameSite=${isProd ? 'None; Secure' : 'Lax'}`,
  );
  return freshId;
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function sanitizeSourceName(rawName: string): string {
  const base = rawName.replace(/\\/g, '/').split('/').pop() ?? 'chat.txt';
  const cleaned = base
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]+/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'chat.txt';
}

export function sanitizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return 'you';
  const cleaned = raw
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/["'`<>\\{}[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return cleaned || 'you';
}

export function sanitizeKeywords(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of list) {
    if (typeof item !== 'string') continue;
    const cleaned = item
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F]+/g, ' ')
      .replace(/["'`<>\\{}[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 20) break;
  }

  return result;
}
