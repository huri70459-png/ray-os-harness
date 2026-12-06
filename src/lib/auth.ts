// S1: Auth Core (scrypt credentials, HS256 JWT httpOnly sessions, RBAC)
// and Network Trust Boundary (DNS rebinding + CSRF + localhost open-mode guard).
//
// Ported for the hosted sandbox: when neither BRAIN_ALLOWED_HOSTS nor APP_URL
// is configured the service runs in hosted-preview mode — any Host is accepted
// but same-origin (Origin/Host match) and non-cross-site requests are still
// enforced. DB-backed helpers are async (Prisma).

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { countUserAccounts, getSetting, upsertSetting } from '@/lib/db';

export const SESSION_COOKIE = 'brain_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 3600;
const SCRYPT_KEYLEN = 64;
const JWT_SECRET_KEY = 'auth_jwt_secret';

export type Role = 'owner' | 'editor' | 'viewer';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

interface JwtPayload extends SessionUser {
  iat: number;
  exp: number;
}

async function jwtSecret(): Promise<Buffer> {
  const val = await getSetting(JWT_SECRET_KEY);
  if (val) return Buffer.from(val, 'hex');
  return createHmac('sha256', 'brain-os-dev-secret').update('jwt').digest();
}

export async function getJwtSecretForSetup(): Promise<string> {
  const existing = await getSetting(JWT_SECRET_KEY);
  if (existing) return existing;
  const secret = randomBytes(32).toString('hex');
  await upsertSetting(JWT_SECRET_KEY, secret);
  return secret;
}

export async function issueSessionToken(user: SessionUser): Promise<{ token: string; exp: number }> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const exp = issuedAt + SESSION_TTL_SECONDS;
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: JwtPayload = { ...user, iat: issuedAt, exp };
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(createHmac('sha256', await jwtSecret()).update(`${header}.${body}`).digest());
  return { token: `${header}.${body}.${sig}`, exp };
}

export async function verifySessionToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac('sha256', await jwtSecret()).update(`${header}.${body}`).digest();
  const provided = fromB64url(sig);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  let payload: JwtPayload;
  try {
    payload = JSON.parse(fromB64url(body).toString('utf8')) as JwtPayload;
  } catch {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
  if (!payload.id || !payload.email || !payload.role) return null;
  return { id: payload.id, email: payload.email, name: payload.name, role: payload.role };
}

export type AuthMode = 'open' | 'enforced';

export interface AuthState {
  mode: AuthMode;
  accountCount: number;
}

export async function getAuthState(): Promise<AuthState> {
  const accountCount = await countUserAccounts();
  if (accountCount === 0) return { mode: 'open', accountCount };
  const override = ((await getSetting('auth_mode')) ?? '').trim();
  return { mode: override === 'open' ? 'open' : 'enforced', accountCount };
}

export function readSessionCookie(req: Request): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE) return rest.join('=');
  }
  return null;
}

export function readAgentToken(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return req.headers.get('x-brain-token');
}

// ---------- S1: network trust boundary ----------

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

function hostnameOf(rawHost: string): string {
  const value = rawHost.trim().toLowerCase();
  if (!value) return '';
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end > 0 ? value.slice(1, end) : value;
  }
  const firstColon = value.indexOf(':');
  if (firstColon > -1 && firstColon === value.lastIndexOf(':')) return value.slice(0, firstColon);
  return value;
}

/**
 * Hosted-preview mode: the sandbox gateway serves the app on a dynamic,
 * non-loopback hostname. When no explicit host configuration exists we accept
 * any Host header but still enforce browser same-origin guarantees below.
 */
function hostedPreviewMode(): boolean {
  return !process.env.BRAIN_ALLOWED_HOSTS && !process.env.APP_URL;
}

function extraAllowedHostnames(): Set<string> {
  const set = new Set(
    (process.env.BRAIN_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => hostnameOf(h))
      .filter(Boolean)
  );
  // In hosted preview outside test mode, allow the configured APP_URL host
  if (process.env.BRAIN_TEST_MODE !== '1' && process.env.APP_URL) {
    try {
      const h = new URL(process.env.APP_URL).hostname.toLowerCase();
      if (h) set.add(h);
    } catch {
      // ignore invalid APP_URL
    }
  }
  return set;
}

export type TrustCheckResult =
  | { ok: true; loopback: boolean; previewHost: boolean }
  | { ok: false; status: 403; error: string };

export function checkTrustedRequest(req: Request): TrustCheckResult {
  const hostname = hostnameOf(req.headers.get('host') ?? '');
  const loopback = LOOPBACK_HOSTNAMES.has(hostname);
  const allowedExtras = extraAllowedHostnames();
  const hosted = hostedPreviewMode();

  if (!loopback && !allowedExtras.has(hostname) && !hosted) {
    return {
      ok: false,
      status: 403,
      error: `Host '${hostname || '(none)'}' is not allowed. Add it to BRAIN_ALLOWED_HOSTS to serve Brain OS on that address.`,
    };
  }

  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return { ok: false, status: 403, error: 'Cross-site requests are not allowed' };
  }

  const origin = req.headers.get('origin');
  if (origin !== null) {
    let originHostname = '';
    try {
      originHostname =
        origin === 'null' ? '' : new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    } catch {
      originHostname = '';
    }
    if (!originHostname || originHostname !== hostname) {
      return { ok: false, status: 403, error: 'Request origin does not match this Brain OS host' };
    }
  }

  let previewHost = hosted;
  if (process.env.BRAIN_TEST_MODE !== '1' && process.env.APP_URL) {
    try {
      previewHost = new URL(process.env.APP_URL).hostname.toLowerCase() === hostname;
    } catch {
      previewHost = false;
    }
  }

  return { ok: true, loopback, previewHost };
}

export interface ApiGuardOptions {
  mutation?: boolean;
  allowAgentToken?: boolean;
}

export type ApiGuardResult =
  | { ok: true; user: SessionUser | null; mode: AuthMode; viaAgent: boolean }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Fail-closed owner session check for the agent-runtime routes
 * (/api/runs, /api/runs/:id, /api/runs/:id/action, /api/agents).
 *
 * Uses the exact same session verification the owner-only routes use
 * (apiGuard -> verifySessionToken -> role check), but it NEVER admits an
 * anonymous request: in open mode (no accounts) there is no owner, so every
 * request is rejected until one bootstraps and signs in. If any part of the
 * chain cannot prove "signed-in owner", the request fails closed.
 */
export type OwnerGuardResult =
  | { ok: true; user: SessionUser }
  | { ok: false; status: 401 | 403; error: string };

export async function requireOwnerSession(
  req: Request,
  opts: { mutation?: boolean } = {}
): Promise<OwnerGuardResult> {
  const guard = await apiGuard(req, opts);
  if (!guard.ok) return guard;
  if (!guard.user) {
    return {
      ok: false,
      status: 401,
      error: 'Agent runtime requires an owner session. Create the owner account and sign in first.',
    };
  }
  if (guard.user.role !== 'owner') {
    return { ok: false, status: 403, error: 'Agent runtime is owner-only.' };
  }
  return { ok: true, user: guard.user };
}

export async function apiGuard(req: Request, opts: ApiGuardOptions = {}): Promise<ApiGuardResult> {
  const trust = checkTrustedRequest(req);
  if (!trust.ok) return trust;

  const state = await getAuthState();
  if (state.mode === 'open') {
    if (!trust.loopback && !trust.previewHost) {
      return {
        ok: false,
        status: 403,
        error:
          'Open mode only serves localhost. Create an owner account before exposing Brain OS on another address.',
      };
    }
    return { ok: true, user: null, mode: state.mode, viaAgent: false };
  }

  const user = await verifySessionToken(readSessionCookie(req));
  if (user) {
    if (opts.mutation && user.role === 'viewer') {
      return { ok: false, status: 403, error: 'Your role (viewer) is read-only for this action' };
    }
    return { ok: true, user, mode: state.mode, viaAgent: false };
  }

  if (opts.allowAgentToken) {
    const configuredToken = (await getSetting('agent_ingest_token')) || process.env.BRAIN_INGEST_TOKEN || '';
    const provided = readAgentToken(req) || '';
    if (configuredToken && provided && configuredToken === provided) {
      return { ok: true, user: null, mode: state.mode, viaAgent: true };
    }
  }

  return { ok: false, status: 401, error: 'Authentication required — sign in to Project Brain OS' };
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}
