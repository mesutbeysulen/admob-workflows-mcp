import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AD_FORMATS, type AdmobApi } from './admob.js';
import { DIMENSIONS, METRICS, earnings, ensureAdUnit, ensureApp, resolvePublisher } from './workflows.js';
import { STORE_CHECKLIST, TEST_IDS, appAdsTxt, integrationGuide } from './integration.js';
import type { Config } from './config.js';

const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const local = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const storeLink = { ...write, destructiveHint: true };
const publisher = z.string().regex(/^pub-\d{10,20}$/).optional().describe('pub-… ; omit when the Google account has one AdMob account');
const platform = z.enum(['IOS', 'ANDROID']);
const format = z.enum(AD_FORMATS);

export interface Deps { api: () => AdmobApi; config: () => Config }

export function createServer(deps: Deps): McpServer {
  const server = new McpServer({ name: 'admob-workflows', version: VERSION });
  const output = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }], structuredContent: { result: value } });
  const pub = async (given?: string) => resolvePublisher(deps.api(), given ?? deps.config().publisherId);

  server.registerTool('accounts_list', {
    description: 'List AdMob accounts (publisher IDs, currency, time zone) the signed-in Google account can use.',
    inputSchema: z.object({}).strict(), annotations: read,
  }, async () => output(await deps.api().accounts()));
  server.registerTool('apps_list', {
    description: 'List AdMob apps with their app IDs (ca-app-pub-…~…), platform, linked store ID and approval state. Use it to find the app before creating ad units.',
    inputSchema: z.object({ publisherId: publisher }).strict(), annotations: read,
  }, async ({ publisherId }) => output(await deps.api().apps(await pub(publisherId))));
  server.registerTool('ad_units_list', {
    description: 'List ad units with their IDs (ca-app-pub-…/…), format and app. Optionally only one app.',
    inputSchema: z.object({ publisherId: publisher, appId: z.string().optional() }).strict(), annotations: read,
  }, async ({ publisherId, appId }) => { const units = await deps.api().adUnits(await pub(publisherId)); return output(appId ? units.filter(u => u.appId === appId) : units); });
  server.registerTool('earnings_report', {
    description: 'AdMob network report: estimated earnings, impressions, clicks, requests and rates for a date range, grouped by the chosen dimensions.',
    inputSchema: z.object({ publisherId: publisher, startDate: z.string(), endDate: z.string(),
      dimensions: z.array(z.enum(DIMENSIONS)).default(['DATE']), metrics: z.array(z.enum(METRICS)).default(['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS']) }).strict(), annotations: read,
  }, async ({ publisherId, ...input }) => output(await earnings(deps.api(), await pub(publisherId), input)));

  server.registerTool('app_create', {
    description: 'Find or create the AdMob app for an iOS or Android app. Returns status exists, created, or manual_required (Google limits creation to approved accounts; then give the user the console steps). With appStoreId the AdMob app is linked to the store listing, which cannot be undone: confirm the ID with the user and pass confirmStoreLink. Omit appStoreId for an app that is not released yet.',
    inputSchema: z.object({ publisherId: publisher, platform, displayName: z.string(), appStoreId: z.string().optional().describe('iOS: numeric App Store ID; Android: package name'), confirmStoreLink: z.boolean().optional() }).strict(), annotations: storeLink,
  }, async ({ publisherId, ...input }) => output(await ensureApp(deps.api(), await pub(publisherId), input, deps.config().allowWrites)));
  server.registerTool('ad_unit_create', {
    description: 'Find or create an ad unit in an AdMob app. Idempotent by app and name. Returns exists, created (with adUnitId), or manual_required with console steps when Google has not granted create access.',
    inputSchema: z.object({ publisherId: publisher, appId: z.string(), displayName: z.string(), format, rewardAmount: z.number().int().optional(), rewardType: z.string().optional() }).strict(), annotations: write,
  }, async ({ publisherId, ...input }) => output(await ensureAdUnit(deps.api(), await pub(publisherId), input, deps.config().allowWrites)));

  server.registerTool('integration_guide', {
    description: 'Ordered steps and code to integrate the Google Mobile Ads SDK: packages, Info.plist or manifest, per-build ad unit IDs (test IDs in debug, real IDs in release), UMP consent, ATT, SDK start and each ad format. No network access.',
    inputSchema: z.object({ platform, formats: z.array(format).min(1), appId: z.string().optional(), adUnitIds: z.record(format, z.string()).optional(), consent: z.boolean().optional(), att: z.boolean().optional() }).strict(), annotations: local,
  }, async input => output(integrationGuide(input)));
  server.registerTool('test_ad_units', {
    description: "Google's demo app IDs and ad unit IDs per platform and format. Safe to use in debug builds.",
    inputSchema: z.object({}).strict(), annotations: local,
  }, async () => output(TEST_IDS));
  server.registerTool('app_ads_txt', {
    description: 'The app-ads.txt line for an AdMob publisher and where to host it.',
    inputSchema: z.object({ publisherId: publisher }).strict(), annotations: local,
  }, async ({ publisherId }) => output(appAdsTxt(publisherId ?? await pub())));
  server.registerTool('store_checklist', {
    description: 'Store-side steps for apps with ads that no API covers: App Privacy / Data safety declarations, ads declaration, store linking.',
    inputSchema: z.object({ platform }).strict(), annotations: local,
  }, async ({ platform }) => output(STORE_CHECKLIST[platform]));
  return server;
}
