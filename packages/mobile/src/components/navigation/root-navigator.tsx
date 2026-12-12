import {
  Redirect,
  Stack,
  type Href,
  useGlobalSearchParams,
  usePathname,
  useSegments,
} from 'expo-router';
import { getLinkingURL } from 'expo-linking';
import { useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useGlobalUser } from '@/context/global-user-context';
import {
  getAuthRouteDecision,
  groupsDirectoryPath,
} from '@/lib/auth-route-policy';
import { normalizeNativeIntentPath } from '@/lib/native-linking';

function getAndroidPublicLaunchPath(): Href | null {
  if (Platform.OS !== 'android') return null;

  const path = normalizeNativeIntentPath(getLinkingURL() ?? '/');
  return /^\/(?:g|invite)\//.test(path) ? (path as Href) : null;
}

export function RootNavigator() {
  const { isAuthenticated, isLoading, needsOnboarding } = useGlobalUser();
  const segments = useSegments();
  const pathname = usePathname();
  const rootSegment = segments[0];
  const [publicLaunchPath, setPublicLaunchPath] = useState(
    getAndroidPublicLaunchPath
  );
  const hasRoute = rootSegment !== undefined || pathname !== '/';
  if (hasRoute && publicLaunchPath) setPublicLaunchPath(null);
  const { returnTo, tab, kind } = useGlobalSearchParams<{
    returnTo?: string;
    tab?: string;
    kind?: string;
  }>();
  const decision = getAuthRouteDecision({
    isLoading,
    isAuthenticated,
    needsOnboarding,
    rootSegment,
    pathname:
      pathname === '/groups'
        ? groupsDirectoryPath(tab)
        : kind === 'group-guest' && /^\/invite\/[a-zA-Z0-9_-]+$/.test(pathname)
          ? `${pathname}?kind=group-guest`
          : pathname,
    returnTo,
  });

  if (decision.kind === 'loading') {
    return (
      <View className='flex-1 items-center justify-center bg-background'>
        <ActivityIndicator size='large' />
      </View>
    );
  }

  // Android can deliver the launch intent before Expo Router exposes its route.
  if (!hasRoute && publicLaunchPath) {
    return <Redirect href={publicLaunchPath} />;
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
