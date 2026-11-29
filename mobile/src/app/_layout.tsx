import React, { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { SocketProvider } from '../context/SocketContext';
import { NotificationProvider } from '../context/NotificationContext';
import { LoadingView } from '../components/common/LoadingView';
import { Colors } from '../constants/theme';

function RootNavigator() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    // If opened on web with a kioskId query param, the user meant to open the Shoeclean Kiosk!
    if (typeof window !== 'undefined' && window.location?.search?.includes('kioskId=')) {
      const search = window.location.search;
      console.log('[Monitoring] Detected kioskId param on monitoring app. Redirecting to dynamic kiosk launcher:', search);
      window.location.replace(`http://localhost:3000/api/launcher/kiosk${search}`);
      return;
    }

    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inOnboardingGroup = segments[0] === '(onboarding)';

    if (!isAuthenticated && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (isAuthenticated) {
      const isOwner = user?.role === 'owner' || user?.role === 'buyer';
      // If owner has explicitly false onboardingCompleted, require onboarding
      const needsOnboarding = isOwner && user?.onboardingCompleted === false;

      if (needsOnboarding && !inOnboardingGroup) {
        router.replace('/(onboarding)/welcome');
      } else if (!needsOnboarding && (inAuthGroup || inOnboardingGroup)) {
        router.replace('/(tabs)');
      }
    }
  }, [isAuthenticated, isLoading, user, segments, router]);

  if (isLoading) {
    return <LoadingView message="Authenticating session..." />;
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: Colors.background },
        }}
      >
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/forgot-password" options={{ headerShown: false }} />
        <Stack.Screen name="(onboarding)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SocketProvider>
          <NotificationProvider>
            <RootNavigator />
          </NotificationProvider>
        </SocketProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
