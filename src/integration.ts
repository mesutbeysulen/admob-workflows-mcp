import type { AdFormat } from './admob.js';

/**
 * Google's demo IDs, from developers.google.com/admob/{ios,android}/test-ads and the quick starts (checked 2026-11-29).
 * They always serve test ads, so they are safe in debug builds; real IDs belong only in release builds.
 */
export const TEST_IDS = {
  IOS: {
    appId: 'ca-app-pub-3940256099942544~1458002511',
    APP_OPEN: 'ca-app-pub-3940256099942544/5575463023',
    BANNER: 'ca-app-pub-3940256099942544/2435281174',
    INTERSTITIAL: 'ca-app-pub-3940256099942544/4411468910',
    NATIVE: 'ca-app-pub-3940256099942544/3986624511',
    REWARDED: 'ca-app-pub-3940256099942544/1712485313',
    REWARDED_INTERSTITIAL: 'ca-app-pub-3940256099942544/6978759866',
  },
  ANDROID: {
    appId: 'ca-app-pub-3940256099942544~3347511713',
    APP_OPEN: 'ca-app-pub-3940256099942544/9257395921',
    BANNER: 'ca-app-pub-3940256099942544/9214589741',
    INTERSTITIAL: 'ca-app-pub-3940256099942544/1033173712',
    NATIVE: 'ca-app-pub-3940256099942544/2247696110',
    REWARDED: 'ca-app-pub-3940256099942544/5224354917',
    REWARDED_INTERSTITIAL: 'ca-app-pub-3940256099942544/5354046379',
  },
} as const;

export const DOCS = {
  IOS: {
    quickStart: 'https://developers.google.com/admob/ios/quick-start',
    consent: 'https://developers.google.com/admob/ios/privacy',
    att: 'https://developers.google.com/admob/ios/privacy/strategies',
    skadnetwork: 'https://developers.google.com/admob/ios/3p-skadnetworks',
    formats: { APP_OPEN: 'app-open', BANNER: 'banner', INTERSTITIAL: 'interstitial', NATIVE: 'native', REWARDED: 'rewarded', REWARDED_INTERSTITIAL: 'rewarded-interstitial' },
  },
  ANDROID: {
    quickStart: 'https://developers.google.com/admob/android/quick-start',
    consent: 'https://developers.google.com/admob/android/privacy',
    formats: { APP_OPEN: 'app-open', BANNER: 'banner', INTERSTITIAL: 'interstitial', NATIVE: 'native', REWARDED: 'rewarded', REWARDED_INTERSTITIAL: 'rewarded-interstitial' },
  },
} as const;

/** Google's own SKAdNetwork ID; the full list for mediation partners lives on the skadnetwork page. */
export const GOOGLE_SKADNETWORK_ID = 'cstr6suwn9.skadnetwork';

const IOS_FORMAT_CODE: Record<AdFormat, string> = {
  BANNER: `let banner = BannerView(adSize: AdSizeBanner)
banner.adUnitID = AdUnitIDs.banner
banner.rootViewController = viewController
banner.load(Request())`,
  INTERSTITIAL: `let interstitial = try await InterstitialAd.load(with: AdUnitIDs.interstitial, request: Request())
interstitial.fullScreenContentDelegate = self
interstitial.present(from: viewController)`,
  REWARDED: `let rewarded = try await RewardedAd.load(with: AdUnitIDs.rewarded, request: Request())
rewarded.present(from: viewController) {
  let reward = rewarded.adReward // grant reward.amount of reward.type
}`,
  REWARDED_INTERSTITIAL: `// Show an intro screen with a way to skip before presenting (Google policy).
let ad = try await RewardedInterstitialAd.load(with: AdUnitIDs.rewardedInterstitial, request: Request())
ad.present(from: viewController) { /* grant ad.adReward */ }`,
  APP_OPEN: `// Load early, present on foreground; app open ads expire after four hours.
let appOpen = try await AppOpenAd.load(with: AdUnitIDs.appOpen, request: Request())
appOpen.present(from: nil)`,
  NATIVE: `let loader = AdLoader(adUnitID: AdUnitIDs.native, rootViewController: viewController, adTypes: [.native], options: nil)
loader.delegate = self // adLoader(_:didReceive nativeAd: NativeAd)
loader.load(Request())`,
};

export interface GuideInput { platform: 'IOS' | 'ANDROID'; formats: AdFormat[]; appId?: string; adUnitIds?: Partial<Record<AdFormat, string>>; consent?: boolean; att?: boolean }

/** A concrete, ordered integration plan with the snippets the assistant edits into the project. */
export function integrationGuide(input: GuideInput) {
  const test = TEST_IDS[input.platform];
  const ids = Object.fromEntries(input.formats.map(f => [f, { debug: test[f], release: input.adUnitIds?.[f] ?? null }]));
  const missing = input.formats.filter(f => !input.adUnitIds?.[f]);
  const common = {
    platform: input.platform,
    appId: { debug: test.appId, release: input.appId ?? null },
    adUnitIds: ids,
    rules: [
      'Debug builds use Google test IDs; release builds use the real IDs. Never click live ads on your own devices: AdMob can disable the account.',
      'Request consent (UMP) on every launch and load ads only when canRequestAds is true.',
      ...(missing.length ? [`No real ad unit ID yet for ${missing.join(', ')}: keep test IDs and leave a clear TODO in release config, or create the units first with ad_unit_create.`] : []),
      ...(input.appId ? [] : ['No real AdMob app ID yet: create the app with app_create (or in the console) before a release build.']),
    ],
  };
  if (input.platform === 'IOS') {
    const consent = input.consent !== false, att = input.att !== false;
    return { ...common, steps: [
      { step: 'Add packages with Swift Package Manager (Up to Next Major Version)', packages: ['https://github.com/googleads/swift-package-manager-google-mobile-ads.git', ...(consent ? ['https://github.com/googleads/swift-package-manager-google-user-messaging-platform.git'] : [])],
        note: 'Requires Xcode 16+ and iOS 13+. CocoaPods (pod \'Google-Mobile-Ads-SDK\') stops receiving new versions after December 2, 2026; prefer SPM.' },
      { step: 'Info.plist', keys: {
        GADApplicationIdentifier: '$(GAD_APPLICATION_IDENTIFIER) — set per configuration: test app ID in Debug, real app ID in Release',
        SKAdNetworkItems: [{ SKAdNetworkIdentifier: GOOGLE_SKADNETWORK_ID }, `…plus Google's partner list from ${DOCS.IOS.skadnetwork} (copy the current table; do not invent IDs)`],
        ...(att ? { NSUserTrackingUsageDescription: 'This identifier will be used to deliver personalized ads to you.' } : {}),
      } },
      { step: 'Ad unit IDs per build', code: `enum AdUnitIDs {
#if DEBUG
${input.formats.map(f => `  static let ${swiftName(f)} = "${test[f]}"`).join('\n')}
#else
${input.formats.map(f => `  static let ${swiftName(f)} = "${input.adUnitIds?.[f] ?? 'TODO_REAL_AD_UNIT_ID'}"`).join('\n')}
#endif
}` },
      ...(consent ? [{ step: 'Consent before ads (UMP), on every launch', code: `import UserMessagingPlatform
ConsentInformation.shared.requestConsentInfoUpdate(with: RequestParameters()) { error in
  Task { @MainActor in
    try? await ConsentForm.loadAndPresentIfRequired(from: nil)
    if ConsentInformation.shared.canRequestAds { startAds() }
  }
}
// Settings screen: show a privacy options button when
// ConsentInformation.shared.privacyOptionsRequirementStatus == .required
// and call ConsentForm.presentPrivacyOptionsForm(from: viewController).`, docs: DOCS.IOS.consent }] : []),
      ...(att ? [{ step: 'App Tracking Transparency', note: `Either enable the IDFA explainer message in UMP (AdMob > Privacy & messaging) or call ATTrackingManager.requestTrackingAuthorization and wait for it before loading ads. ${DOCS.IOS.att}` }] : []),
      { step: 'Start the SDK once', code: `import GoogleMobileAds
func startAds() { MobileAds.shared.start() }` },
      ...input.formats.map(f => ({ step: `${f} ad`, code: IOS_FORMAT_CODE[f], docs: `https://developers.google.com/admob/ios/${DOCS.IOS.formats[f]}` })),
      { step: 'Verify', note: 'Build and run in the simulator (simulators are test devices automatically); each placement must show a "Test Ad" label.' },
    ] };
  }
  return { ...common, steps: [
    { step: 'Gradle (app module)', code: `implementation("com.google.android.gms:play-services-ads:25.5.0")${input.consent !== false ? '\nimplementation("com.google.android.ump:user-messaging-platform:4.0.0")' : ''}`,
      note: 'minSdk 24, compileSdk 35 or higher. Check the quick start for a newer version before adding.' },
    { step: 'AndroidManifest.xml inside <application>', code: `<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="\${admobAppId}"/>`, note: 'Set manifestPlaceholders admobAppId per build type: test app ID for debug, real app ID for release. A missing value crashes with "Missing application ID".' },
    { step: 'Ad unit IDs per build type', code: `buildTypes {
  debug { ${input.formats.map(f => `buildConfigField("String", "AD_${f}", "\\"${test[f]}\\"")`).join('; ')} }
  release { ${input.formats.map(f => `buildConfigField("String", "AD_${f}", "\\"${input.adUnitIds?.[f] ?? 'TODO_REAL_AD_UNIT_ID'}\\"")`).join('; ')} }
}` },
    ...(input.consent !== false ? [{ step: 'Consent before ads (UMP), on every launch', code: `val consent = UserMessagingPlatform.getConsentInformation(this)
consent.requestConsentInfoUpdate(this, ConsentRequestParameters.Builder().build(), {
  UserMessagingPlatform.loadAndShowConsentFormIfRequired(this) { _ ->
    if (consent.canRequestAds()) startAds()
  }
}, { _ -> if (consent.canRequestAds()) startAds() })`, docs: DOCS.ANDROID.consent }] : []),
    { step: 'Start the SDK once, off the main thread', code: `CoroutineScope(Dispatchers.IO).launch { MobileAds.initialize(this@MainActivity) {} }` },
    ...input.formats.map(f => ({ step: `${f} ad`, note: `Follow Google's ${f.toLowerCase().replaceAll('_', ' ')} guide for the current class names and load call; use BuildConfig.AD_${f}.`, docs: `https://developers.google.com/admob/android/${DOCS.ANDROID.formats[f]}` })),
    { step: 'Verify', note: 'Run on an emulator (emulators are test devices automatically); each placement must show a "Test Ad" label.' },
  ] };
}
function swiftName(format: AdFormat): string {
  return format.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** The app-ads.txt line for AdMob; compare it with the snippet in AdMob > Apps > app-ads.txt. */
export function appAdsTxt(publisherId: string) {
  if (!/^pub-\d{10,20}$/.test(publisherId)) throw new Error('Publisher ID looks like pub-1234567890123456.');
  return {
    line: `google.com, ${publisherId}, DIRECT, f08c47fec0942fa0`,
    hostAt: 'https://<developer-website-domain>/app-ads.txt — the domain must match the developer website in your App Store / Google Play listing.',
    note: 'AdMob checks the file within about 24 hours. Copy AdMob\'s own snippet (Apps > View all apps > app-ads.txt) if it differs.',
  };
}

/** Store-side steps that no API covers. */
export const STORE_CHECKLIST = {
  IOS: [
    'App Store Connect > App Privacy: declare data used by ads (Identifiers > Device ID, Usage Data, Diagnostics; "used for third-party advertising"; tracking if you use IDFA). No API exists for this; apple-connect lists it under submission_manual_steps.',
    'If the app asks for tracking, the review notes should say where the ATT prompt appears.',
    'After release, link the AdMob app to the App Store listing (app_create with appStoreId, or AdMob console > App settings).',
  ],
  ANDROID: [
    'Google Play Console > App content > Ads: declare that the app contains ads.',
    'Data safety form: declare advertising ID and device identifiers collected by the Mobile Ads SDK.',
    'After release, link the AdMob app to the Play listing by package name.',
  ],
} as const;
