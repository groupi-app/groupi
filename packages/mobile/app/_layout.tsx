import '../global.css';

import * as Sentry from '@sentry/react-native';
import { useEffect } from 'react';
import {
  Redirect,
  Stack,
  type Href,
  useGlobalSearchParams,
  usePathname,
  useSegments,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Toast from 'react-native-toast-message';
import { PortalHost } from '@rn-primitives/portal';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ActionMenuProvider } from '@/components/ui/action-menu';
import { MemberDrawerProvider } from '@/components/events/member-drawer';

import { ConvexClientProvider } from '@/providers/convex-provider';
import { ThemeProvider, useTheme } from '@/theme/theme-provider';
import {
  GlobalUserProvider,
  useGlobalUser,
} from '@/context/global-user-context';
import { GlobalPresenceTracker } from '@/components/global-presence-tracker';
import { setupPlatformAdapters } from '@/lib/platform-setup';
import {
  PushNotificationProvider,
  PushNotificationResponseHandler,
} from '@/context/push-notification-context';
import { configureForegroundNotifications } from '@/lib/push-notifications';
import { getAuthRouteDecision } from '@/lib/auth-route-policy';
import { ActivityIndicator, Platform, View } from 'react-native';

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
let sentVerificationError = false;

function reportSignedPreviewVerification() {
  if (
    sentVerificationError ||
    process.env.EXPO_PUBLIC_GROUPI_SENTRY_VERIFICATION !== 'true' ||
    Updates.channel !== 'sentry-verification' ||
    !Sentry.isInitialized()
  ) {
    return;
  }

  sentVerificationError = true;
  const eventId = Sentry.captureException(
    new Error(
      `Groupi signed preview Sentry verification (2026-12-12 ${Platform.OS})`
    ),
    { fingerprint: ['groupi-signed-preview-sentry-20261212', Platform.OS] }
  );
  console.info('Groupi Sentry signed preview event', eventId);
  void Sentry.flush(10000);
}

if (!__DEV__ && Platform.OS !== 'web' && sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: Updates.channel ?? 'local',
    sendDefaultPii: false,
  });
  const scope = Sentry.getGlobalScope();
  scope.setTag('expo-is-embedded-update', Updates.isEmbeddedLaunch);
  if (Updates.updateId) {
    scope.setTag('expo-update-id', Updates.updateId);
  }
  const manifest = Updates.manifest;
  const metadata =
    manifest && 'metadata' in manifest ? manifest.metadata : null;
  if (
    metadata &&
    'updateGroup' in metadata &&
    typeof metadata.updateGroup === 'string'
  ) {
    scope.setTag('expo-update-group-id', metadata.updateGroup);
  }
}

SplashScreen.preventAutoHideAsync();
configureForegroundNotifications();

function ThemedStatusBar() {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

function RootNavigator() {
  const { isAuthenticated, isLoading, needsOnboarding } = useGlobalUser();
  const segments = useSegments();
  const pathname = usePathname();
  const { returnTo } = useGlobalSearchParams<{ returnTo?: string }>();
  const decision = getAuthRouteDecision({
    isLoading,
    isAuthenticated,
    needsOnboarding,
    rootSegment: segments[0],
    pathname,
    returnTo,
  });

  if (decision.kind === 'loading') {
    return (
      <View className='flex-1 items-center justify-center bg-background'>
        <ActivityIndicator size='large' />
      </View>
    );
  }

  if (decision.kind === 'sign-in') {
    return (
      <Redirect
        href={{
          pathname: '/(auth)/sign-in',
          params: decision.returnTo ? { returnTo: decision.returnTo } : {},
        }}
      />
    );
  }

  if (decision.kind === 'onboarding') {
    return (
      <Redirect
        href={{
          pathname: '/onboarding',
          params: decision.returnTo ? { returnTo: decision.returnTo } : {},
        }}
      />
    );
  }

  if (decision.kind === 'home') {
    return <Redirect href='/(tabs)' />;
  }

  if (decision.kind === 'return-to') {
    return <Redirect href={decision.destination as Href} />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name='(auth)' />
      <Stack.Screen name='(tabs)' />
      <Stack.Screen
        name='onboarding'
        options={{
          gestureEnabled: false,
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name='event/[eventId]'
        options={{
          gestureEnabled: true,
          gestureDirection: 'horizontal',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name='create-event/index'
        options={{
          presentation: 'modal',
          gestureEnabled: true,
          animation: 'slide_from_bottom',
        }}
      />
      <Stack.Screen
        name='friends/index'
        options={{
          presentation: 'modal',
          gestureEnabled: true,
          animation: 'slide_from_bottom',
        }}
      />
      <Stack.Screen
        name='profile/[userId]'
        options={{
          gestureEnabled: true,
          gestureDirection: 'horizontal',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name='settings'
        options={{
          gestureEnabled: true,
          gestureDirection: 'horizontal',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name='invites/index'
        options={{
          gestureEnabled: true,
          gestureDirection: 'horizontal',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name='notifications/index'
        options={{
          gestureEnabled: true,
          gestureDirection: 'horizontal',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name='invite/[inviteId]'
        options={{
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
    </Stack>
  );
}

function RootLayout() {
  useEffect(() => {
    const cleanup = setupPlatformAdapters();
    SplashScreen.hideAsync();
    reportSignedPreviewVerification();
    return cleanup;
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ConvexClientProvider>
          <ThemeProvider>
            <GlobalUserProvider>
              <PushNotificationProvider>
                <BottomSheetModalProvider>
                  <ActionMenuProvider>
                    <MemberDrawerProvider>
                      <RootNavigator />
                      <PushNotificationResponseHandler />
                    </MemberDrawerProvider>
                  </ActionMenuProvider>
                </BottomSheetModalProvider>
                <GlobalPresenceTracker />
                <ThemedStatusBar />
                <PortalHost />
                <Toast />
              </PushNotificationProvider>
            </GlobalUserProvider>
          </ThemeProvider>
        </ConvexClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);
