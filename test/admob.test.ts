import test from 'node:test';
import assert from 'node:assert/strict';
import { AdmobClient, AdmobError } from '../src/admob.js';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('client pages through results, sends the bearer token and uses v1beta only for creation', async () => {
  const calls: { url: string; method: string; auth: string | null }[] = [];
  const fetcher = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), method: init.method!, auth: new Headers(init.headers).get('authorization') });
    if (String(url).includes('/adUnits?') && !String(url).includes('pageToken')) return json(200, { adUnits: [{ adUnitId: 'a' }], nextPageToken: 'p2' });
    if (String(url).includes('pageToken=p2')) return json(200, { adUnits: [{ adUnitId: 'b' }] });
    if (init.method === 'POST') return json(200, { adUnitId: 'new' });
    return json(200, { account: [{ name: 'accounts/pub-1234567890123456', publisherId: 'pub-1234567890123456' }] });
  }) as typeof fetch;
  const client = new AdmobClient(async () => 'tok', fetcher);
  assert.equal((await client.accounts())[0]!.publisherId, 'pub-1234567890123456');
  assert.deepEqual((await client.adUnits('pub-1234567890123456')).map(u => u.adUnitId), ['a', 'b']);
  await client.createAdUnit('pub-1234567890123456', { appId: 'x', displayName: 'n', adFormat: 'BANNER' });
  assert(calls.every(c => c.auth === 'Bearer tok'));
  assert.match(calls.at(-1)!.url, /\/v1beta\/accounts\/pub-1234567890123456\/adUnits$/);
  assert(calls.slice(0, -1).every(c => c.url.includes('/v1/')));
  await assert.rejects(client.apps('../x'), /Publisher ID/);
});

test('Google errors keep status and reason; 403 marks limited access', async () => {
  const client = new AdmobClient(async () => 'tok', (async () => json(403, { error: { status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } })) as typeof fetch);
  await assert.rejects(client.createApp('pub-1234567890123456', { platform: 'IOS' }), (error: unknown) => {
    assert(error instanceof AdmobError && error.limitedAccess);
    assert.match((error as Error).message, /403 \(PERMISSION_DENIED\). The caller does not have permission/);
    return true;
  });
});
