import test from 'node:test';
import assert from 'node:assert/strict';
import { AdmobError, type AdmobApi, type App, type AdUnit } from '../src/admob.js';
import { earnings, ensureAdUnit, ensureApp, findApp, resolvePublisher } from '../src/workflows.js';

const PUB = 'pub-1234567890123456';
function fake(opts: { apps?: App[]; units?: AdUnit[]; deny?: boolean } = {}) {
  const created: unknown[] = [];
  const api: AdmobApi = {
    accounts: async () => [{ name: `accounts/${PUB}`, publisherId: PUB }],
    apps: async () => opts.apps ?? [],
    adUnits: async () => opts.units ?? [],
    createApp: async (_p, app) => { if (opts.deny) throw new AdmobError(403, 'PERMISSION_DENIED', ''); created.push(app); return { ...app, appId: 'ca-app-pub-1234567890123456~1' }; },
    createAdUnit: async (_p, unit) => { if (opts.deny) throw new AdmobError(403, 'PERMISSION_DENIED', ''); created.push(unit); return { ...unit, adUnitId: 'ca-app-pub-1234567890123456/9' }; },
    networkReport: async () => [
      { header: { localizationSettings: { currencyCode: 'USD' } } },
      { row: { dimensionValues: { DATE: { value: '20261101' } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: '1500000' }, IMPRESSIONS: { integerValue: '42' } } } },
      { footer: { matchingRowCount: '1' } },
    ],
  };
  return { api, created };
}
const fanus: App = { appId: 'ca-app-pub-1234567890123456~5', platform: 'IOS', linkedAppInfo: { appStoreId: '6832619878', displayName: 'Fanus' } };

test('publisher is picked automatically from a single account', async () => {
  assert.equal(await resolvePublisher(fake().api), PUB);
  assert.equal(await resolvePublisher(fake().api, 'pub-9999999999999999'), 'pub-9999999999999999');
});

test('apps are found by store ID or name, and creation is idempotent', async () => {
  assert.equal(findApp([fanus], { platform: 'IOS', appStoreId: '6832619878' }), fanus);
  assert.equal(findApp([fanus], { platform: 'ANDROID', displayName: 'fanus' }), undefined);
  assert.equal((await ensureApp(fake({ apps: [fanus] }).api, PUB, { platform: 'IOS', displayName: 'Fanus', appStoreId: '6832619878' }, true)).status, 'exists');
  const unlinked = fake();
  assert.equal((await ensureApp(unlinked.api, PUB, { platform: 'IOS', displayName: 'MindLane' }, true)).status, 'created');
  assert.deepEqual(unlinked.created[0], { platform: 'IOS', manualAppInfo: { displayName: 'MindLane' } });
});

test('linking to a store needs explicit confirmation, valid IDs and writes enabled', async () => {
  const f = fake();
  await assert.rejects(ensureApp(f.api, PUB, { platform: 'IOS', displayName: 'X', appStoreId: '6832619878' }, true), /cannot be undone/);
  await assert.rejects(ensureApp(f.api, PUB, { platform: 'IOS', displayName: 'X', appStoreId: 'com.x' }, true), /numeric App Store ID/);
  await assert.rejects(ensureApp(f.api, PUB, { platform: 'ANDROID', displayName: 'X', appStoreId: '123' }, true), /package name/);
  await assert.rejects(ensureApp(f.api, PUB, { platform: 'IOS', displayName: 'X' }, false), /allowWrites/);
  assert.equal((await ensureApp(f.api, PUB, { platform: 'IOS', displayName: 'X', appStoreId: '6832619878', confirmStoreLink: true }, true)).status, 'created');
  assert.deepEqual(f.created[0], { platform: 'IOS', linkedAppInfo: { appStoreId: '6832619878' } });
});

test('without Google create access the tools return console steps instead of failing', async () => {
  const denied = fake({ deny: true, apps: [fanus] });
  const app = await ensureApp(denied.api, PUB, { platform: 'IOS', displayName: 'New app' }, true);
  assert.equal(app.status, 'manual_required');
  const unit = await ensureAdUnit(denied.api, PUB, { appId: fanus.appId!, displayName: 'Home banner', format: 'BANNER' }, true);
  assert.equal(unit.status, 'manual_required');
  assert.match(JSON.stringify(unit), /Ad units > Add ad unit/);
});

test('ad units are idempotent by app and name, and validate rewards and ownership', async () => {
  const existing: AdUnit = { appId: fanus.appId, displayName: 'Home banner', adFormat: 'BANNER', adUnitId: 'ca-app-pub-1234567890123456/1' };
  const f = fake({ apps: [fanus], units: [existing] });
  assert.equal((await ensureAdUnit(f.api, PUB, { appId: fanus.appId!, displayName: 'Home banner', format: 'BANNER' }, true)).status, 'exists');
  await assert.rejects(ensureAdUnit(f.api, PUB, { appId: fanus.appId!, displayName: 'Home banner', format: 'INTERSTITIAL' }, true), /already exists with format BANNER/);
  await assert.rejects(ensureAdUnit(f.api, PUB, { appId: 'ca-app-pub-1234567890123456~77', displayName: 'X', format: 'BANNER' }, true), /not in AdMob account/);
  await assert.rejects(ensureAdUnit(f.api, PUB, { appId: fanus.appId!, displayName: 'X', format: 'BANNER', rewardAmount: 5, rewardType: 'coins' }, true), /only to REWARDED/);
  const r = await ensureAdUnit(f.api, PUB, { appId: fanus.appId!, displayName: 'Bonus', format: 'REWARDED', rewardAmount: 5, rewardType: 'coins' }, true);
  assert.equal(r.status, 'created');
  assert.deepEqual(f.created[0], { appId: fanus.appId, displayName: 'Bonus', adFormat: 'REWARDED', rewardSettings: { unitAmount: '5', unitType: 'coins' } });
});

test('earnings rows are flattened and micros converted', async () => {
  const report = await earnings(fake().api, PUB, { startDate: '2026-11-01', endDate: '2026-11-01', dimensions: ['DATE'], metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS'] });
  assert.deepEqual(report, { currency: 'USD', rows: [{ DATE: '20261101', ESTIMATED_EARNINGS: 1.5, IMPRESSIONS: 42 }] });
  await assert.rejects(earnings(fake().api, PUB, { startDate: '2026/11/01', endDate: '2026-11-01', dimensions: [], metrics: ['CLICKS'] }), /YYYY-MM-DD/);
});
