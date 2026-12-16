import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import appConfig from '../app.config';
import { APP_LINK_PATH_PREFIXES } from '../src/lib/public-urls';

describe('native app-link configuration', () => {
  it('uses the shared Groupi brand icon and a store-safe generated iOS asset', () => {
    const webIcon = readFileSync(
      new URL('../../web/public/icons/icon-1024x1024.png', import.meta.url)
    );
    const expoIcon = readFileSync(
      new URL('../assets/icon.png', import.meta.url)
    );
    const iosIcon = readFileSync(
      new URL(
        '../ios/Groupi/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png',
        import.meta.url
      )
    );

    expect(appConfig.icon).toBe('./assets/icon.png');
    expect(appConfig.android.adaptiveIcon.backgroundColor).toBe('#8200AD');
    expect(expoIcon.equals(webIcon)).toBe(true);
    // Expo prebuild converts the palette PNG to RGB, so the bytes differ even
    // though the source pixels are the same. Verify its PNG header, dimensions,
    // and non-alpha RGB color type instead of its compression representation.
    expect(iosIcon.subarray(1, 4).toString()).toBe('PNG');
    expect(iosIcon.readUInt32BE(16)).toBe(1024);
    expect(iosIcon.readUInt32BE(20)).toBe(1024);
    expect(iosIcon[25]).toBe(2);
  });

  it('is linked to the production Expo project', () => {
    expect(appConfig.owner).toBe('groupi-app');
    expect(appConfig.slug).toBe('groupi-mobile');
    expect(appConfig.ios.bundleIdentifier).toBe('com.groupi.mobile');
    expect(appConfig.android.package).toBe('com.groupi.mobile');
    expect(appConfig.extra.eas.projectId).toBe(
      '15aeaffd-755c-4f24-96b9-dd9f1bc25e6f'
    );
  });

  it('accepts only native-compatible over-the-air updates', () => {
    expect(appConfig.runtimeVersion).toBe('2');
    expect(appConfig.updates).toEqual({
      url: 'https://u.expo.dev/15aeaffd-755c-4f24-96b9-dd9f1bc25e6f',
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
    });

    const androidResources = readFileSync(
      new URL(
        '../android/app/src/main/res/values/strings.xml',
        import.meta.url
      ),
      'utf8'
    );
    const iosUpdatesConfig = readFileSync(
      new URL('../ios/Groupi/Supporting/Expo.plist', import.meta.url),
      'utf8'
    );

    expect(androidResources).toContain(
      `<string name="expo_runtime_version">${appConfig.runtimeVersion}</string>`
    );
    expect(iosUpdatesConfig).toMatch(
      new RegExp(
        `<key>EXUpdatesRuntimeVersion<\\/key>\\s*<string>${appConfig.runtimeVersion}<\\/string>`
      )
    );
  });

  it('keeps native passkey ceremonies on the iOS main queue', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')
    ) as {
      pnpm?: { patchedDependencies?: Record<string, string> };
    };
    const patchPath =
      packageJson.pnpm?.patchedDependencies?.[
        '@lobehub/expo-better-auth-passkey@1.0.2'
      ];

    expect(patchPath).toBe(
      'patches/@lobehub__expo-better-auth-passkey@1.0.2.patch'
    );
    if (!patchPath) {
      throw new Error('Native passkey dependency patch is not configured');
    }

    const nativePatch = readFileSync(
      new URL(`../../../${patchPath}`, import.meta.url),
      'utf8'
    );

    expect(nativePatch.match(/\.runOnQueue\(\.main\)/g)).toHaveLength(2);
  });

  it('declares matching iOS and Android associations for the public host', () => {
    expect(appConfig.ios.associatedDomains).toEqual([
      'applinks:www.groupi.gg',
      'webcredentials:www.groupi.gg',
    ]);
    expect(appConfig.android.intentFilters).toHaveLength(
      APP_LINK_PATH_PREFIXES.length
    );
    expect(appConfig.android.intentFilters).toEqual(
      expect.arrayContaining(
        APP_LINK_PATH_PREFIXES.map(pathPrefix =>
          expect.objectContaining({
            autoVerify: true,
            data: [
              {
                scheme: 'https',
                host: 'www.groupi.gg',
                pathPrefix,
              },
            ],
          })
        )
      )
    );
  });

  it('keeps checked-in native projects aligned with Expo config', () => {
    const entitlements = readFileSync(
      new URL('../ios/Groupi/Groupi.entitlements', import.meta.url),
      'utf8'
    );
    const infoPlist = readFileSync(
      new URL('../ios/Groupi/Info.plist', import.meta.url),
      'utf8'
    );
    const manifest = readFileSync(
      new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url),
      'utf8'
    );
    const expoPlist = readFileSync(
      new URL('../ios/Groupi/Supporting/Expo.plist', import.meta.url),
      'utf8'
    );

    expect(entitlements).toContain('applinks:www.groupi.gg');
    expect(entitlements).toContain('webcredentials:www.groupi.gg');
    expect(infoPlist).toContain('<key>UIBackgroundModes</key>');
    expect(infoPlist).toContain('<string>remote-notification</string>');
    expect(appConfig.plugins).toContainEqual([
      'expo-notifications',
      expect.objectContaining({ enableBackgroundRemoteNotifications: true }),
    ]);
    expect(manifest).toContain('android:autoVerify="true"');
    expect(manifest).toContain(
      'expo.modules.updates.ENABLED" android:value="true"'
    );
    expect(manifest).toContain(
      'https://u.expo.dev/15aeaffd-755c-4f24-96b9-dd9f1bc25e6f'
    );
    expect(expoPlist).toContain('<key>EXUpdatesEnabled</key>');
    expect(expoPlist).toContain('<true/>');
    expect(expoPlist).toContain(
      '<string>https://u.expo.dev/15aeaffd-755c-4f24-96b9-dd9f1bc25e6f</string>'
    );
    expect(appConfig.ios.supportsTablet).toBe(false);
    expect(infoPlist).not.toContain('NSMicrophoneUsageDescription');
    expect(manifest).toContain(
      'android.permission.RECORD_AUDIO" tools:node="remove"'
    );
    expect(manifest).toContain(
      'android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"'
    );
    expect(appConfig.plugins).toContainEqual([
      'expo-image-picker',
      expect.objectContaining({ microphonePermission: false }),
    ]);
    for (const pathPrefix of APP_LINK_PATH_PREFIXES) {
      expect(manifest).toContain(`android:pathPrefix="${pathPrefix}"`);
    }
  });
});

describe('Expo build destinations', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    [
      'preview',
      'https://test.groupi.gg',
      'https://zany-rooster-824.convex.cloud',
    ],
    [
      'production',
      'https://www.groupi.gg',
      'https://trustworthy-warthog-524.convex.cloud',
    ],
    [
      'acceptance',
      'https://www.groupi.gg',
      'https://trustworthy-warthog-524.convex.cloud',
    ],
    [
      'production-test',
      'https://www.groupi.gg',
      'https://trustworthy-warthog-524.convex.cloud',
    ],
  ])('resolves %s for the intended project', async (profile, web, convex) => {
    vi.resetModules();
    vi.stubEnv('EAS_BUILD_PROFILE', profile);
    vi.stubEnv('EXPO_PUBLIC_BASE_URL', web);
    vi.stubEnv('EXPO_PUBLIC_BETTER_AUTH_URL', web);
    vi.stubEnv('EXPO_PUBLIC_CONVEX_URL', convex);

    await expect(import('../app.config')).resolves.toMatchObject({
      default: { owner: 'groupi-app' },
    });
  });

  it.each([
    ['preview', 'EXPO_PUBLIC_BASE_URL', undefined],
    [
      'preview',
      'EXPO_PUBLIC_CONVEX_URL',
      ' https://zany-rooster-824.convex.cloud',
    ],
    ['preview', 'EXPO_PUBLIC_BETTER_AUTH_URL', 'https://www.groupi.gg'],
    [
      'preview',
      'EXPO_PUBLIC_CONVEX_URL',
      'https://trustworthy-warthog-524.convex.cloud',
    ],
    ['preview', 'EXPO_PUBLIC_BASE_URL', 'https://test.groupi.gg/path'],
    [
      'production',
      'EXPO_PUBLIC_CONVEX_URL',
      'https://zany-rooster-824.convex.cloud',
    ],
    ['production', 'EAS_PROJECT_ID', 'wrong-project'],
    ['production', 'EAS_BUILD_PROJECT_ID', 'wrong-project'],
  ])('rejects an invalid %s %s', async (profile, name, value) => {
    vi.resetModules();
    const web =
      profile === 'preview'
        ? 'https://test.groupi.gg'
        : 'https://www.groupi.gg';
    const convex =
      profile === 'preview'
        ? 'https://zany-rooster-824.convex.cloud'
        : 'https://trustworthy-warthog-524.convex.cloud';
    vi.stubEnv('EAS_BUILD_PROFILE', profile);
    vi.stubEnv('EXPO_PUBLIC_BASE_URL', web);
    vi.stubEnv('EXPO_PUBLIC_BETTER_AUTH_URL', web);
    vi.stubEnv('EXPO_PUBLIC_CONVEX_URL', convex);
    vi.stubEnv(name, value);

    await expect(import('../app.config')).rejects.toThrow(name);
  });
});
