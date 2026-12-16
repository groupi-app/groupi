import linkingConfig from './linking.config.json';

const appLinkHost = linkingConfig.appLinkHost;
const releaseProjectId = '15aeaffd-755c-4f24-96b9-dd9f1bc25e6f';
const easProjectId =
  process.env.EAS_PROJECT_ID?.trim() ||
  process.env.EAS_BUILD_PROJECT_ID?.trim() ||
  releaseProjectId;
const buildProfile = process.env.EAS_BUILD_PROFILE;
const productionBackedProfiles = new Set([
  'acceptance',
  'production',
  'production-test',
]);

function requireDeploymentUrl(
  name:
    | 'EXPO_PUBLIC_BASE_URL'
    | 'EXPO_PUBLIC_BETTER_AUTH_URL'
    | 'EXPO_PUBLIC_CONVEX_URL',
  expected: string,
  environment: 'preview' | 'production'
) {
  const value = process.env[name]?.trim();
  if (value !== expected && value !== `${expected}/`) {
    throw new Error(
      `Set ${name}=${expected} in the EAS ${environment} environment for the ${buildProfile} build profile.`
    );
  }
}

if (
  buildProfile === 'preview' ||
  productionBackedProfiles.has(buildProfile ?? '')
) {
  const environment = buildProfile === 'preview' ? 'preview' : 'production';
  const web =
    environment === 'preview'
      ? 'https://test.groupi.gg'
      : 'https://www.groupi.gg';
  const convex =
    environment === 'preview'
      ? 'https://zany-rooster-824.convex.cloud'
      : 'https://trustworthy-warthog-524.convex.cloud';
  for (const name of ['EAS_PROJECT_ID', 'EAS_BUILD_PROJECT_ID'] as const) {
    const projectId = process.env[name]?.trim();
    if (projectId && projectId !== releaseProjectId) {
      throw new Error(
        `${name} must identify @groupi-app/groupi-mobile (${releaseProjectId}) for the ${buildProfile} build profile.`
      );
    }
  }
  requireDeploymentUrl('EXPO_PUBLIC_BASE_URL', web, environment);
  requireDeploymentUrl('EXPO_PUBLIC_BETTER_AUTH_URL', web, environment);
  requireDeploymentUrl('EXPO_PUBLIC_CONVEX_URL', convex, environment);
}

export default {
  name: 'Groupi',
  slug: 'groupi-mobile',
  owner: 'groupi-app',
  version: '0.4.1',
  // This native runtime is intentionally independent from the app/package
  // version. Keep it stable for JavaScript-only OTA releases and increment it
  // whenever native dependencies or native configuration change.
  runtimeVersion: '2',
  updates: {
    url: `https://u.expo.dev/${easProjectId}`,
    checkAutomatically: 'ON_LOAD' as const,
    fallbackToCacheTimeout: 0,
  },
  orientation: 'portrait',
  scheme: 'groupi',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain' as const,
    backgroundColor: '#ffffff',
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.groupi.mobile',
    associatedDomains: [
      `applinks:${appLinkHost}`,
      `webcredentials:${appLinkHost}`,
    ],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#8200AD',
    },
    package: 'com.groupi.mobile',
    googleServicesFile: './google-services.json',
    intentFilters: linkingConfig.pathPrefixes.map(pathPrefix => ({
      action: 'VIEW',
      autoVerify: true,
      data: [{ scheme: 'https', host: appLinkHost, pathPrefix }],
      category: ['BROWSABLE', 'DEFAULT'],
    })),
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    '@react-native-community/datetimepicker',
    'expo-font',
    [
      'expo-image-picker',
      {
        photosPermission:
          'Groupi uses your photo library when you choose images for events, posts, and replies.',
        cameraPermission:
          'Groupi uses your camera when you take images for events, posts, and replies.',
        microphonePermission: false,
      },
    ],
    [
      'expo-notifications',
      {
        defaultChannel: 'default',
        icon: './assets/notification-icon.png',
        color: '#6d28d9',
        enableBackgroundRemoteNotifications: true,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    eas: {
      projectId: easProjectId,
    },
  },
};
