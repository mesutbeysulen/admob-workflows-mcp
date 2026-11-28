import { AdmobError, AD_FORMATS, type AdFormat, type AdmobApi, type App, type AdUnit } from './admob.js';

const CONSOLE = 'https://apps.admob.com';

/** Picks the configured publisher, or the only account the signed-in user can see. */
export async function resolvePublisher(api: AdmobApi, configured?: string): Promise<string> {
  if (configured) return configured;
  const accounts = await api.accounts();
  if (accounts.length === 1) return accounts[0]!.publisherId;
  if (!accounts.length) throw new Error('This Google account has no AdMob account. Sign up at https://admob.google.com first.');
  throw new Error(`Several AdMob accounts: ${accounts.map(a => a.publisherId).join(', ')}. Pass publisherId or set it in the config.`);
}

export interface ManualSteps { status: 'manual_required'; reason: string; steps: string[]; console: string; then: string }
const manual = (reason: string, steps: string[], then: string): ManualSteps => ({ status: 'manual_required', reason, steps, console: CONSOLE, then });
const LIMITED = 'Google limits apps.create and adUnits.create to approved accounts (HTTP 403). Ask your AdMob account manager for API create access to automate this; until then create it in the AdMob console.';

const appName = (app: App) => app.linkedAppInfo?.displayName ?? app.manualAppInfo?.displayName ?? '';
/** Matches by store ID first (iOS numeric App Store ID or Android package), then by exact display name. */
export function findApp(apps: App[], query: { platform: 'IOS' | 'ANDROID'; appStoreId?: string; displayName?: string }): App | undefined {
  const same = apps.filter(app => app.platform === query.platform);
  if (query.appStoreId) { const linked = same.find(app => app.linkedAppInfo?.appStoreId === query.appStoreId); if (linked) return linked; }
  if (query.displayName) return same.find(app => appName(app).toLowerCase() === query.displayName!.toLowerCase());
  return undefined;
}

export interface EnsureAppInput {
  platform: 'IOS' | 'ANDROID'; displayName: string; appStoreId?: string;
  /** Linking to a store listing cannot be undone, so it needs an explicit yes. */
  confirmStoreLink?: boolean;
}
export async function ensureApp(api: AdmobApi, publisherId: string, input: EnsureAppInput, allowWrites: boolean) {
  if (!input.displayName.trim() || [...input.displayName].length > 80) throw new Error('App display name must be 1-80 characters.');
  if (input.appStoreId && !(input.platform === 'IOS' ? /^\d{6,12}$/ : /^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/).test(input.appStoreId))
    throw new Error(input.platform === 'IOS' ? 'iOS appStoreId is the numeric App Store ID, e.g. 6832619878.' : 'Android appStoreId is the package name, e.g. com.example.app.');
  const existing = findApp(await api.apps(publisherId), input);
  if (existing) return { status: 'exists' as const, app: existing };
  if (!allowWrites) throw new Error('Writes are off in the admob-mcp config (allowWrites: false).');
  if (input.appStoreId && input.confirmStoreLink !== true)
    throw new Error('Linking an AdMob app to a store listing cannot be undone. Confirm the appStoreId with the user, then pass confirmStoreLink: true; or omit appStoreId to create an unlinked app and link it later in the console.');
  const body: App = { platform: input.platform, ...(input.appStoreId ? { linkedAppInfo: { appStoreId: input.appStoreId } } : { manualAppInfo: { displayName: input.displayName } }) };
  try {
    return { status: 'created' as const, app: await api.createApp(publisherId, body) };
  } catch (error) {
    if (!(error instanceof AdmobError && error.limitedAccess)) throw error;
    return manual(LIMITED, [
      'Open the AdMob console and choose Apps > Add app.',
      `Platform: ${input.platform === 'IOS' ? 'iOS' : 'Android'}. ${input.appStoreId ? `Is it listed on a supported app store? Yes; search for ${input.appStoreId}.` : 'Is it listed on a supported app store? No (link it after release).'}`,
      `App name: ${input.displayName}. Finish and copy the App ID (ca-app-pub-...~...).`,
    ], 'Give the App ID back to the assistant, or run apps_list; integration continues with that ID.');
  }
}

export interface EnsureAdUnitInput { appId: string; displayName: string; format: AdFormat; rewardAmount?: number; rewardType?: string }
export async function ensureAdUnit(api: AdmobApi, publisherId: string, input: EnsureAdUnitInput, allowWrites: boolean) {
  if (!/^ca-app-pub-\d+~\d+$/.test(input.appId)) throw new Error('appId looks like ca-app-pub-1234567890123456~1234567890.');
  if (!AD_FORMATS.includes(input.format)) throw new Error(`Format must be one of ${AD_FORMATS.join(', ')}.`);
  if (!input.displayName.trim() || [...input.displayName].length > 80) throw new Error('Ad unit name must be 1-80 characters.');
  const reward = input.rewardAmount !== undefined || input.rewardType !== undefined;
  if (reward && input.format !== 'REWARDED') throw new Error('Reward settings apply only to REWARDED ad units.');
  if (reward && (!Number.isInteger(input.rewardAmount) || input.rewardAmount! < 1 || !input.rewardType?.trim())) throw new Error('Reward needs a whole rewardAmount of 1 or more and a rewardType such as coins.');
  const units = await api.adUnits(publisherId);
  if (!(await api.apps(publisherId)).some(app => app.appId === input.appId)) throw new Error(`App ${input.appId} is not in AdMob account ${publisherId}.`);
  const existing = units.find(unit => unit.appId === input.appId && unit.displayName === input.displayName);
  if (existing) {
    if (existing.adFormat !== input.format) throw new Error(`An ad unit named "${input.displayName}" already exists with format ${existing.adFormat}. Pick another name.`);
    return { status: 'exists' as const, adUnit: existing };
  }
  if (!allowWrites) throw new Error('Writes are off in the admob-mcp config (allowWrites: false).');
  const body: AdUnit = { appId: input.appId, displayName: input.displayName, adFormat: input.format,
    ...(reward ? { rewardSettings: { unitAmount: String(input.rewardAmount), unitType: input.rewardType! } } : {}) };
  try {
    return { status: 'created' as const, adUnit: await api.createAdUnit(publisherId, body) };
  } catch (error) {
    if (!(error instanceof AdmobError && error.limitedAccess)) throw error;
    return manual(LIMITED, [
      'Open the AdMob console, choose Apps, pick the app, then Ad units > Add ad unit.',
      `Format: ${FORMAT_LABEL[input.format]}. Name: ${input.displayName}.${reward ? ` Reward: ${input.rewardAmount} ${input.rewardType}.` : ''}`,
      'Create it and copy the ad unit ID (ca-app-pub-.../...).',
    ], 'Give the ad unit ID back to the assistant, or run ad_units_list; until then the app uses Google test IDs.');
  }
}
const FORMAT_LABEL: Record<AdFormat, string> = { APP_OPEN: 'App open', BANNER: 'Banner', INTERSTITIAL: 'Interstitial', NATIVE: 'Native advanced', REWARDED: 'Rewarded', REWARDED_INTERSTITIAL: 'Rewarded interstitial' };

export const METRICS = ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS', 'AD_REQUESTS', 'MATCHED_REQUESTS', 'IMPRESSION_RPM', 'SHOW_RATE', 'MATCH_RATE'] as const;
export const DIMENSIONS = ['DATE', 'MONTH', 'APP', 'AD_UNIT', 'COUNTRY', 'FORMAT', 'PLATFORM'] as const;
const date = (value: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); if (!m) throw new Error('Dates are YYYY-MM-DD.'); return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }; };

/** Network report flattened to plain rows; earnings are converted from micros to the account currency. */
export async function earnings(api: AdmobApi, publisherId: string, input: { startDate: string; endDate: string; dimensions: string[]; metrics: string[] }) {
  if (!input.dimensions.every(d => (DIMENSIONS as readonly string[]).includes(d))) throw new Error(`Dimensions: ${DIMENSIONS.join(', ')}.`);
  if (!input.metrics.length || !input.metrics.every(m => (METRICS as readonly string[]).includes(m))) throw new Error(`Metrics: ${METRICS.join(', ')}.`);
  const spec = { dateRange: { startDate: date(input.startDate), endDate: date(input.endDate) }, dimensions: input.dimensions, metrics: input.metrics,
    ...(input.dimensions.includes('DATE') ? { sortConditions: [{ dimension: 'DATE', order: 'ASCENDING' }] } : {}) };
  const parts = await api.networkReport(publisherId, spec) as Record<string, any>[];
  const currency = parts.find(p => p.header)?.header?.localizationSettings?.currencyCode;
  const rows = parts.filter(p => p.row).map(p => {
    const out: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(p.row.dimensionValues ?? {}) as [string, any][]) out[key] = value.displayLabel ?? value.value;
    for (const [key, value] of Object.entries(p.row.metricValues ?? {}) as [string, any][])
      out[key] = value.microsValue !== undefined ? Number(value.microsValue) / 1e6 : value.integerValue !== undefined ? Number(value.integerValue) : Number(value.doubleValue);
    return out;
  });
  const warnings = parts.flatMap(p => p.footer?.warnings ?? []).map((w: any) => w.description ?? w.type);
  return { currency, rows, ...(warnings.length ? { warnings } : {}) };
}
