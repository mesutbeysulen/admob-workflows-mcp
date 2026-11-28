import test from 'node:test';
import assert from 'node:assert/strict';
import { TEST_IDS, appAdsTxt, integrationGuide } from '../src/integration.js';

test("test IDs match Google's published demo IDs", () => {
  assert.equal(TEST_IDS.IOS.appId, 'ca-app-pub-3940256099942544~1458002511');
  assert.equal(TEST_IDS.IOS.INTERSTITIAL, 'ca-app-pub-3940256099942544/4411468910');
  assert.equal(TEST_IDS.ANDROID.REWARDED, 'ca-app-pub-3940256099942544/5224354917');
  for (const ids of Object.values(TEST_IDS)) for (const [key, id] of Object.entries(ids)) assert.match(id, key === 'appId' ? /^ca-app-pub-3940256099942544~\d+$/ : /^ca-app-pub-3940256099942544\/\d+$/);
});

test('iOS guide keeps test IDs in debug and real IDs in release, with consent and SKAdNetwork', () => {
  const guide = integrationGuide({ platform: 'IOS', formats: ['BANNER', 'REWARDED'], appId: 'ca-app-pub-1~2', adUnitIds: { BANNER: 'ca-app-pub-1/3' } });
  const text = JSON.stringify(guide);
  assert.match(text, /#if DEBUG/);
  assert.match(text, /static let banner = \\"ca-app-pub-3940256099942544\/2435281174\\"/);
  assert.match(text, /static let banner = \\"ca-app-pub-1\/3\\"/);
  assert.match(text, /static let rewarded = \\"TODO_REAL_AD_UNIT_ID\\"/);
  assert.match(text, /cstr6suwn9\.skadnetwork/);
  assert.match(text, /canRequestAds/);
  assert.match(text, /MobileAds\.shared\.start\(\)/);
  assert.match(text, /No real ad unit ID yet for REWARDED/);
});

test('Android guide uses manifest placeholders and build types', () => {
  const text = JSON.stringify(integrationGuide({ platform: 'ANDROID', formats: ['INTERSTITIAL'], consent: false }));
  assert.match(text, /com.google.android.gms.ads.APPLICATION_ID/);
  assert.match(text, /AD_INTERSTITIAL/);
  assert(!text.includes('user-messaging-platform'));
});

test('app-ads.txt line', () => {
  assert.equal(appAdsTxt('pub-1234567890123456').line, 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0');
  assert.throws(() => appAdsTxt('1234'), /Publisher ID/);
});
