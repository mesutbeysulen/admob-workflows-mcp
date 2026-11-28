import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { SCOPES, accessTokenProvider, authorizationUrl, exchangeCode, pkce, readClientFile, saveToken, waitForCode } from '../src/oauth.js';

test('client file, PKCE and the authorization URL', () => {
  const dir = mkdtempSync(join(tmpdir(), 'admob-oauth-'));
  try {
    const file = join(dir, 'client.json');
    writeFileSync(file, JSON.stringify({ installed: { client_id: 'id.apps.googleusercontent.com', client_secret: 's' } }));
    const client = readClientFile(file);
    writeFileSync(file, '{}');
    assert.throws(() => readClientFile(file), /Desktop app/);
    const { verifier, challenge } = pkce();
    assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
    const url = new URL(authorizationUrl(client, 'http://127.0.0.1:5000/callback', [SCOPES.readonly, SCOPES.monetization], challenge, 'st'));
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('scope'), `${SCOPES.readonly} ${SCOPES.monetization}`);
    assert(!url.toString().includes('client_secret'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('loopback callback accepts only the matching state', async () => {
  const good = await waitForCode('abc');
  const res = await fetch(`${good.redirectUri}?state=abc&code=CODE`);
  assert.equal(res.status, 200);
  assert.equal(await good.code, 'CODE');
  good.close();
  const bad = await waitForCode('abc');
  const rejected = assert.rejects(bad.code, /State mismatch/);
  assert.equal((await fetch(`${bad.redirectUri}?state=zzz&code=CODE`)).status, 400);
  await rejected;
  bad.close();
});

test('code exchange stores a private refresh token; access tokens are cached', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'admob-oauth-'));
  const bodies: string[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => { bodies.push(String(init.body)); return new Response(JSON.stringify({ refresh_token: 'r', access_token: 'a', expires_in: 3600, scope: SCOPES.readonly })); }) as typeof fetch;
  try {
    const client = { clientId: 'id', clientSecret: 's' };
    const token = await exchangeCode(client, 'c', 'v', 'http://127.0.0.1:1/callback', fetcher);
    assert.deepEqual(token.scopes, [SCOPES.readonly]);
    const file = join(dir, 'token.json');
    saveToken(file, token);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const provider = accessTokenProvider(client, file, fetcher);
    assert.equal(await provider(), 'a');
    assert.equal(await provider(), 'a');
    assert.equal(bodies.length, 2, 'one exchange plus one refresh; the second call is cached');
    assert.match(bodies[1]!, /grant_type=refresh_token/);
  } finally { rmSync(dir, { recursive: true }); }
});
