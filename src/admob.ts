const ORIGIN = 'https://admob.googleapis.com';

export class AdmobError extends Error {
  constructor(public status: number, public reason: string, detail: string) {
    super(`AdMob API HTTP ${status}${reason ? ` (${reason})` : ''}. ${detail}`.trim());
  }
  /** apps.create and adUnits.create are limited access; Google answers 403 until the account is granted. */
  get limitedAccess(): boolean { return this.status === 403; }
}

export interface Account { name: string; publisherId: string; reportingTimeZone?: string; currencyCode?: string }
export interface App {
  name?: string; appId?: string; platform?: 'IOS' | 'ANDROID';
  manualAppInfo?: { displayName?: string };
  linkedAppInfo?: { appStoreId?: string; displayName?: string; androidAppStores?: string[] };
  appApprovalState?: string;
}
export interface AdUnit {
  name?: string; adUnitId?: string; appId?: string; displayName?: string; adFormat?: string; adTypes?: string[];
  rewardSettings?: { unitAmount?: string; unitType?: string };
}
export const AD_FORMATS = ['APP_OPEN', 'BANNER', 'INTERSTITIAL', 'NATIVE', 'REWARDED', 'REWARDED_INTERSTITIAL'] as const;
export type AdFormat = typeof AD_FORMATS[number];

export interface AdmobApi {
  accounts(): Promise<Account[]>;
  apps(publisherId: string): Promise<App[]>;
  adUnits(publisherId: string): Promise<AdUnit[]>;
  createApp(publisherId: string, app: App): Promise<App>;
  createAdUnit(publisherId: string, adUnit: AdUnit): Promise<AdUnit>;
  networkReport(publisherId: string, spec: unknown): Promise<unknown[]>;
}

export class AdmobClient implements AdmobApi {
  constructor(private token: () => Promise<string>, private fetcher: typeof fetch = fetch) {}
  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await this.fetcher(new URL(path, ORIGIN), {
      method, redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${await this.token()}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data: unknown = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
    if (!response.ok) {
      const error = (data as { error?: { status?: string; message?: string } }).error;
      throw new AdmobError(response.status, error?.status ?? '', (error?.message ?? '').slice(0, 300));
    }
    return data as T;
  }
  private async paged<T>(path: string, key: string): Promise<T[]> {
    const rows: T[] = [];
    let token: string | undefined;
    for (let page = 0; page < 50; page++) {
      const query = new URLSearchParams({ pageSize: '1000', ...(token ? { pageToken: token } : {}) });
      const data = await this.request<Record<string, unknown>>('GET', `${path}?${query}`);
      rows.push(...((data[key] as T[] | undefined) ?? []));
      token = data.nextPageToken as string | undefined;
      if (!token) return rows;
    }
    throw new Error(`More than 50 pages of ${key}; refusing to read further.`);
  }
  async accounts(): Promise<Account[]> { return (await this.request<{ account?: Account[] }>('GET', '/v1/accounts')).account ?? []; }
  async apps(publisherId: string): Promise<App[]> { return this.paged<App>(`/v1/accounts/${pub(publisherId)}/apps`, 'apps'); }
  async adUnits(publisherId: string): Promise<AdUnit[]> { return this.paged<AdUnit>(`/v1/accounts/${pub(publisherId)}/adUnits`, 'adUnits'); }
  async createApp(publisherId: string, app: App): Promise<App> { return this.request('POST', `/v1beta/accounts/${pub(publisherId)}/apps`, app); }
  async createAdUnit(publisherId: string, adUnit: AdUnit): Promise<AdUnit> { return this.request('POST', `/v1beta/accounts/${pub(publisherId)}/adUnits`, adUnit); }
  async networkReport(publisherId: string, spec: unknown): Promise<unknown[]> {
    const data = await this.request<unknown>('POST', `/v1/accounts/${pub(publisherId)}/networkReport:generate`, { reportSpec: spec });
    return Array.isArray(data) ? data : [data];
  }
}
function pub(publisherId: string): string {
  if (!/^pub-\d{10,20}$/.test(publisherId)) throw new Error('Publisher ID looks like pub-1234567890123456.');
  return publisherId;
}
