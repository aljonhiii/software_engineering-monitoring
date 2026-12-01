import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { Colors, Spacing } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { getMachineStatusApi, skipKioskLocationSetupApi } from '../../api/machineApi';
import { KioskTargetBadge } from '../../components/onboarding/KioskTargetBadge';
import {
  KioskLocationTarget,
  isSettingsMode,
  nextOnboardingTarget,
  targetParams,
} from '../../utils/kioskLocationFlow';

export default function LocationMethodScreen() {
  const router = useRouter();
  const { user, completeOnboarding, refreshUser } = useAuth();
  const params = useLocalSearchParams<{
    kioskId?: string;
    kioskName?: string;
    stepIndex?: string;
    totalToSetup?: string;
    mode?: string;
    currentLat?: string;
    currentLng?: string;
  }>();
  const settingsMode = isSettingsMode(params.mode);

  const [selectedMethod, setSelectedMethod] = useState<'gps' | 'manual'>('gps');
  const [isRequestingGps, setIsRequestingGps] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Which kiosk this run sets up. Settings (and the next onboarding step) pass it in;
  // a fresh onboarding run looks up the first assigned kiosk that has no location yet.
  const [target, setTarget] = useState<KioskLocationTarget>(() => ({
    kioskId: params.kioskId,
    kioskName: params.kioskName,
    stepIndex: params.stepIndex,
    totalToSetup: params.totalToSetup,
    mode: settingsMode ? 'settings' : 'onboarding',
  }));
  const [isResolvingTarget, setIsResolvingTarget] = useState(!params.kioskId && !settingsMode);

  useEffect(() => {
    if (params.kioskId || settingsMode) return;
    let active = true;
    getMachineStatusApi()
      .then((res) => {
        if (!active || !res.success || !Array.isArray(res.kiosks)) return;
        const next = nextOnboardingTarget(res.kiosks, user?.pendingLocationKioskIds);
        if (next) setTarget(next);
      })
      .catch((err) => console.warn('[Onboarding] Could not load assigned kiosks:', err?.message))
      .finally(() => {
        if (active) setIsResolvingTarget(false);
      });
    return () => {
      active = false;
    };
  }, [params.kioskId, settingsMode, user?.pendingLocationKioskIds]);

  const forward = targetParams(target);
  // When updating from Settings, open the map on the kiosk's saved spot.
  const savedSpot =
    params.currentLat && params.currentLng
      ? { initialLat: params.currentLat, initialLng: params.currentLng }
      : {};

  const goToManualMap = () =>
    router.push({
      pathname: '/(onboarding)/map-select',
      params: { ...forward, ...savedSpot, method: 'manual' },
    });

  const handleContinue = async () => {
    if (selectedMethod === 'manual') {
      goToManualMap();
      return;
    }

    // Selected GPS method
    setGpsError(null);
    setIsRequestingGps(true);

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setIsRequestingGps(false);
        setGpsError('Location access was not granted. Please select your location manually on the map.');
        Alert.alert(
          'Permission Required',
          'GPS location access was not granted. You can still select your kiosk location manually on the map.',
          [
            { text: 'Select Manually', onPress: goToManualMap },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const lat = position.coords.latitude;
      const lng = position.coords.longitude;

      setIsRequestingGps(false);

      router.push({
        pathname: '/(onboarding)/map-select',
        params: {
          ...forward,
          initialLat: String(lat),
          initialLng: String(lng),
          method: 'gps',
        },
      });
    } catch (err: any) {
      console.warn('GPS location fetch error:', err);
      setIsRequestingGps(false);
      setGpsError('Unable to detect GPS position. Please check your connection or choose manual map selection.');
      Alert.alert(
        'GPS Service Unavailable',
        'Could not obtain an accurate GPS fix. You can pinpoint your kiosk location manually on the map.',
        [
          { text: 'Select Manually', onPress: goToManualMap },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }
  };

  // Settings always offers a way back; onboarding only when there is a previous screen.
  const showBack = settingsMode || router.canGoBack();
  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else if (settingsMode) router.replace('/(tabs)/settings');
  };
  const handleSkipLocation = async () => {
    setIsSkipping(true);
    try {
      await skipKioskLocationSetupApi();
      completeOnboarding();
      await refreshUser();
      router.replace('/(tabs)');
    } catch (err: any) {
      Alert.alert(
        'Could not skip right now',
        err?.message || 'Please check your connection and try again.'
      );
    } finally {
      setIsSkipping(false);
    }
  };
  const hasSavedSpot = Boolean(params.currentLat && params.currentLng);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      <View style={styles.container}>
        {/* Top Header with Safe Area Spacing - Lowered a bit */}
        <View style={styles.header}>
          {showBack && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={handleBack}
              activeOpacity={0.7}
            >
              <Feather name="chevron-left" size={24} color="#1E293B" />
            </TouchableOpacity>
          )}
          <View style={styles.titleWrapper}>
            <Text style={styles.screenTitle}>
              {!settingsMode
                ? 'Kiosk Location'
                : hasSavedSpot
                ? 'Update Kiosk Location'
                : 'Set Kiosk Location'}
            </Text>
            <Text style={styles.screenSubtitle}>
              {!settingsMode
                ? 'Let’s find your kiosk’s home. Register the physical location so you can monitor and manage where your KixCleen machine operates.'
                : hasSavedSpot
                ? 'Choose how to set this kiosk’s new location. It replaces the saved one on your dashboard and the public locator map.'
                : 'This kiosk has no location yet. Register where it is installed so it appears on your dashboard and the public locator map.'}
            </Text>
            {isResolvingTarget ? (
              <ActivityIndicator size="small" color={Colors.indigo} style={{ marginTop: 10 }} />
            ) : (
              <KioskTargetBadge {...target} />
            )}
          </View>
          <View style={{ width: 36 }} />
        </View>

        {/* Options List - Placed close to top title */}
        <View style={styles.cardsContainer}>
          {gpsError && (
            <View style={styles.errorBanner}>
              <Feather name="alert-circle" size={15} color={Colors.red} />
              <Text style={styles.errorBannerText}>{gpsError}</Text>
            </View>
          )}

          {/* Option 1: Current Location */}
          <TouchableOpacity
            style={[
              styles.methodCard,
              selectedMethod === 'gps' && styles.methodCardActive,
            ]}
            onPress={() => setSelectedMethod('gps')}
            activeOpacity={0.85}
          >
            <View
              style={[
                styles.iconWash,
                selectedMethod === 'gps' && styles.iconWashActive,
              ]}
            >
              <Feather
                name="navigation"
                size={20}
                color={selectedMethod === 'gps' ? '#FFFFFF' : '#64748B'}
              />
            </View>
            <View style={styles.cardTextContent}>
              <Text
                style={[
                  styles.cardTitle,
                  selectedMethod === 'gps' && styles.cardTitleActive,
                ]}
              >
                I&apos;m at the location
              </Text>
              <Text
                style={[
                  styles.cardSubtitle,
                  selectedMethod === 'gps' && styles.cardSubtitleActive,
                ]}
              >
                Already at your planned installation site? Let your device detect your current location.
              </Text>
              <Text style={styles.cardHelper}>
                For the most accurate result, stand where your kiosk will be installed.
              </Text>
            </View>
            <View
              style={[
                styles.radioRing,
                selectedMethod === 'gps' && styles.radioRingActive,
              ]}
            >
              {selectedMethod === 'gps' && <View style={styles.radioDot} />}
            </View>
          </TouchableOpacity>

          {/* Option 2: Select Manually */}
          <TouchableOpacity
            style={[
              styles.methodCard,
              selectedMethod === 'manual' && styles.methodCardActive,
            ]}
            onPress={() => setSelectedMethod('manual')}
            activeOpacity={0.85}
          >
            <View
              style={[
                styles.iconWash,
                selectedMethod === 'manual' && styles.iconWashActive,
              ]}
            >
              <MaterialCommunityIcons
                name="map-marker-radius-outline"
                size={22}
                color={selectedMethod === 'manual' ? '#FFFFFF' : '#64748B'}
              />
            </View>
            <View style={styles.cardTextContent}>
              <Text
                style={[
                  styles.cardTitle,
                  selectedMethod === 'manual' && styles.cardTitleActive,
                ]}
              >
                I&apos;ll choose on the map
              </Text>
              <Text
                style={[
                  styles.cardSubtitle,
                  selectedMethod === 'manual' && styles.cardSubtitleActive,
                ]}
              >
                Not at the installation site yet? Search for your city and barangay, then pinpoint the exact location on the map.
              </Text>
              <Text style={styles.cardHelper}>
                Pinpoint your exact spot manually. You can drag the pin to any street in Zamboanga City.
              </Text>
            </View>
            <View
              style={[
                styles.radioRing,
                selectedMethod === 'manual' && styles.radioRingActive,
              ]}
            >
              {selectedMethod === 'manual' && <View style={styles.radioDot} />}
            </View>
          </TouchableOpacity>

          {/* Helpful Guidance Card */}
          <View style={styles.guidanceCard}>
            <View style={styles.guidanceHeader}>
              <Feather name="info" size={14} color="#64748B" />
              <Text style={styles.guidanceTitle}>Why register your kiosk location?</Text>
            </View>
            <Text style={styles.guidanceBody}>
              Your physical coordinates place your kiosk on the public customer locator map and connect live telemetry directly to your owner dashboard.
            </Text>
          </View>
        </View>

        {/* Bottom Section */}
        <View style={styles.bottomSection}>
          {/* 3 Minimal Carousel Dots (Second Dot Active) */}
          {!settingsMode && (
            <View style={styles.dotsRow}>
              <View style={styles.dot} />
              <View style={[styles.dot, styles.dotActive]} />
              <View style={styles.dot} />
            </View>
          )}

          {/* Stadium Pill Button */}
          <TouchableOpacity
            style={styles.pillButton}
            activeOpacity={0.85}
            onPress={handleContinue}
            disabled={isRequestingGps || isResolvingTarget || isSkipping}
          >
            {isRequestingGps ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.pillButtonText}>
                {selectedMethod === 'gps' ? 'Use Current Location' : 'Select on Map'}
              </Text>
            )}
          </TouchableOpacity>

          {!settingsMode && (
            <TouchableOpacity
              style={styles.skipButton}
              activeOpacity={0.7}
              onPress={handleSkipLocation}
              disabled={isRequestingGps || isSkipping}
            >
              {isSkipping ? (
                <ActivityIndicator size="small" color="#64748B" />
              ) : (
                <Text style={styles.skipButtonText}>Set up later</Text>
              )}
            </TouchableOpacity>
          )}

          {/* Clean Home Indicator Bar */}
          <View style={styles.homeIndicator} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.xl,
    justifyContent: 'space-between',
    paddingTop: 24, // Lowered a bit from top
    paddingBottom: Spacing.xs,
  },
  header: {
    alignItems: 'center',
    marginBottom: 16,
    position: 'relative',
  },
  backButton: {
    position: 'absolute',
    left: 0,
    top: 2,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  titleWrapper: {
    alignItems: 'center',
    paddingHorizontal: 36,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 4,
    textAlign: 'center',
  },
  screenSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 290,
  },
  cardsContainer: {
    gap: 14,
    flex: 1,
    paddingTop: 16, // Places options close to header
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    borderRadius: 10,
    padding: Spacing.sm,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: Colors.red,
    lineHeight: 16,
  },
  methodCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  methodCardActive: {
    borderColor: Colors.indigo,
    borderWidth: 2,
    backgroundColor: '#F1F5F9', // dark white when chosen (removes violet light)
    shadowColor: '#000',        // clean neutral shadow (removes violet glow)
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  iconWash: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWashActive: {
    backgroundColor: Colors.indigo,
  },
  cardTextContent: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 2,
  },
  cardTitleActive: {
    color: '#0F172A', // deep dark slate (removes violet text)
  },
  cardSubtitle: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 16,
  },
  cardSubtitleActive: {
    color: '#475569', // clear slate (removes violet text)
    fontWeight: '500',
  },
  cardHelper: {
    fontSize: 11,
    color: '#94A3B8',
    lineHeight: 15,
    marginTop: 4,
  },
  radioRing: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioRingActive: {
    borderColor: Colors.indigo,
    backgroundColor: '#FFFFFF', // clean white inside ring (removes violet wash)
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.indigo,
  },
  guidanceCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.md,
    marginTop: 4,
  },
  guidanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  guidanceTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  guidanceBody: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 16,
  },
  bottomSection: {
    width: '100%',
    alignItems: 'center',
    paddingBottom: Spacing.xs,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: Spacing.md,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#CBD5E1',
  },
  dotActive: {
    width: 20,
    backgroundColor: Colors.indigo,
  },
  pillButton: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.indigo,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 3,
  },
  pillButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  skipButton: {
    width: '100%',
    height: 44,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipButtonText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
  homeIndicator: {
    width: 134,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    marginTop: 10,
  },
});
