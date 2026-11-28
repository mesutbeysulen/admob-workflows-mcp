import { createServer, type Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { writePrivateJson } from './config.js';

export const SCOPES = {
  readonly: 'https://www.googleapis.com/auth/admob.readonly',
  report: 'https://www.googleapis.com/auth/admob.report',
  /** Needed by apps.create and adUnits.create (v1beta, limited access). */
  monetization: 'https://www.googleapis.com/auth/admob.monetization',
} as const;
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface OAuthClient { clientId: string; clientSecret: string }
export interface StoredToken { refreshToken: string; scopes: string[]; createdAt: string }

/** Reads a Google Cloud OAuth client file (Desktop app). Only the ID and secret are kept in memory. */
export function readClientFile(path: string): OAuthClient {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { throw new Error('OAuth client file is missing or not valid JSON.'); }
  const section = (raw as { installed?: Record<string, unknown>; web?: Record<string, unknown> }).installed ?? (raw as { web?: Record<string, unknown> }).web;
  const clientId = section?.client_id, clientSecret = section?.client_secret;
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') throw new Error('OAuth client file has no client_id/client_secret. Download it from Google Cloud: APIs & Services > Credentials > OAuth client ID > Desktop app.');
  return { clientId, clientSecret };
}

const base64url = (buffer: Buffer) => buffer.toString('base64url');
export function pkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}
export function authorizationUrl(client: OAuthClient, redirectUri: string, scopes: string[], challenge: string, state: string): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({ client_id: client.clientId, redirect_uri: redirectUri, response_type: 'code', scope: scopes.join(' '),
    access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state }).toString();
  return url.toString();
}

/** Waits for Google's redirect on a loopback port; resolves with the authorization code. */
export function waitForCode(state: string, timeoutMs = 5 * 60_000): Promise<{ redirectUri: string; code: Promise<string>; close: () => void }> {
  return new Promise((resolveStart, rejectStart) => {
    let resolveCode!: (code: string) => void, rejectCode!: (error: Error) => void;
    const code = new Promise<string>((ok, fail) => { resolveCode = ok; rejectCode = fail; });
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const error = url.searchParams.get('error');
      const ok = !error && url.searchParams.get('state') === state && url.searchParams.get('code');
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/plain; charset=utf-8' }).end(ok ? 'AdMob MCP is authorized. You can close this tab.' : 'Authorization failed. Return to the terminal.');
      if (ok) resolveCode(url.searchParams.get('code')!); else rejectCode(new Error(error ? `Google returned ${error}.` : 'State mismatch; start auth-setup again.'));
    });
    const timer = setTimeout(() => rejectCode(new Error('Timed out waiting for authorization.')), timeoutMs);
    const close = () => { clearTimeout(timer); server.close(); };
    server.once('error', rejectStart);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') { rejectStart(new Error('Could not open a loopback port.')); return; }
      resolveStart({ redirectUri: `http://127.0.0.1:${address.port}/callback`, code, close });
    });
  });
}

async function tokenRequest(body: Record<string, string>, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  const response = await fetcher(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`Google token endpoint returned ${response.status}${typeof data.error === 'string' ? ` (${data.error})` : ''}. Run auth-setup again if the grant was revoked.`);
  return data;
}
export async function exchangeCode(client: OAuthClient, code: string, verifier: string, redirectUri: string, fetcher: typeof fetch = fetch): Promise<StoredToken> {
  const data = await tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri }, fetcher);
  if (typeof data.refresh_token !== 'string') throw new Error('Google did not return a refresh token. Remove the app at myaccount.google.com/permissions and run auth-setup again.');
  return { refreshToken: data.refresh_token, scopes: typeof data.scope === 'string' ? data.scope.split(' ') : [], createdAt: new Date().toISOString() };
}
export function saveToken(file: string, token: StoredToken): void { writePrivateJson(file, token); }
export function readToken(file: string): StoredToken {
  if (!existsSync(file)) throw new Error('Not authorized yet. Run: admob-mcp auth-setup --client-file /absolute/client_secret.json');
  const token = JSON.parse(readFileSync(file, 'utf8')) as StoredToken;
  if (typeof token.refreshToken !== 'string') throw new Error('Token file is damaged. Run auth-setup again.');
  return token;
}

/** Returns a cached access token, refreshing it a minute before expiry. Tokens never leave this process. */
export function accessTokenProvider(client: OAuthClient, tokenFile: string, fetcher: typeof fetch = fetch): () => Promise<string> {
  let cached: { token: string; expires: number } | undefined;
  return async () => {
    if (cached && cached.expires > Date.now() + 60_000) return cached.token;
    const stored = readToken(tokenFile);
    const data = await tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: stored.refreshToken, grant_type: 'refresh_token' }, fetcher);
    if (typeof data.access_token !== 'string') throw new Error('Google did not return an access token.');
    cached = { token: data.access_token, expires: Date.now() + Number(data.expires_in ?? 3600) * 1000 };
    return cached.token;
  };
}
