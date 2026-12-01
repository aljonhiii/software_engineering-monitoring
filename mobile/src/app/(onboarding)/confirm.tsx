import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { getMachineStatusApi, registerKioskLocationApi } from '../../api/machineApi';
import { useAuth } from '../../context/AuthContext';
import {
  InteractiveKioskMap,
} from '../../components/map/InteractiveKioskMap';
import { KioskTargetBadge } from '../../components/onboarding/KioskTargetBadge';
import { Colors, Spacing } from '../../constants/theme';
import {
  KioskLocationTarget,
  isSettingsMode,
  nextOnboardingTarget,
  targetParams,
} from '../../utils/kioskLocationFlow';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export default function ConfirmLocationScreen() {
  const router = useRouter();
  const { completeOnboarding, refreshUser } = useAuth();
  const params = useLocalSearchParams<{
    latitude: string;
    longitude: string;
    address: string;
    barangay?: string;
    city?: string;
    locationName?: string;
    method?: string;
    kioskId?: string;
    kioskName?: string;
    stepIndex?: string;
    totalToSetup?: string;
    mode?: string;
  }>();
  const target: KioskLocationTarget = {
    kioskId: params.kioskId,
    kioskName: params.kioskName,
    stepIndex: params.stepIndex,
    totalToSetup: params.totalToSetup,
    mode: params.mode,
  };
  const settingsMode = isSettingsMode(params.mode);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const latitude = params.latitude ? parseFloat(params.latitude) : 6.9214;
  const longitude = params.longitude ? parseFloat(params.longitude) : 122.0790;
  const address = params.address || 'Gov. Camins Ave (Near KCC Mall)';
  const barangay = params.barangay || 'Canelar';
  const city = params.city || 'Zamboanga City';
  const locationName = params.locationName || `${address}, Brgy. ${barangay}`;
  const method = params.method || 'manual';
  const kioskLabel = params.kioskName || params.kioskId || 'your kiosk';

  /** Onboarding: more kiosks still need a location, so open the flow for the next one. */
  const goToNextPendingKiosk = async (pendingIds: string[]) => {
    let next: KioskLocationTarget | null = null;
    try {
      const status = await getMachineStatusApi();
      if (status.success && Array.isArray(status.kiosks)) {
        next = nextOnboardingTarget(status.kiosks, pendingIds);
      }
    } catch (err: any) {
      console.warn('[Onboarding] Could not load the next kiosk:', err?.message);
    }
    if (!next) {
      const total = Number(params.totalToSetup) || 0;
      next = {
        kioskId: pendingIds[0],
        stepIndex: total ? String(total - pendingIds.length + 1) : undefined,
        totalToSetup: total ? String(total) : undefined,
        mode: 'onboarding',
      };
    }

    // Start the next kiosk on a fresh stack so Back cannot resubmit the previous one.
    if (router.canDismiss()) router.dismissAll();
    router.replace({ pathname: '/(onboarding)/location-method', params: targetParams(next) });

    const savedStep = Number(params.stepIndex) || Number(next.stepIndex) - 1;
    const total = Number(next.totalToSetup) || Number(params.totalToSetup);
    Alert.alert(
      savedStep > 0 && total > 0 ? `Location Saved (${savedStep} of ${total})` : 'Location Saved',
      `Next, set the location for ${next.kioskName || next.kioskId}.`
    );
  };

  const handleConfirmLocation = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await registerKioskLocationApi({
        kioskId: params.kioskId || undefined,
        latitude,
        longitude,
        address,
        barangay,
        city,
        locationName,
      });

      if (!res.success) {
        setIsSubmitting(false);
        setErrorMessage(res.message || 'Failed to register kiosk location. Please try again.');
        return;
      }

      await refreshUser();
      setIsSubmitting(false);
      const pendingIds = res.pendingLocationKioskIds || [];

      if (settingsMode) {
        router.dismissTo('/(tabs)/settings');
        Alert.alert('Location Updated', `${kioskLabel} is now registered at ${address}, ${city}.`);
        return;
      }

      if (pendingIds.length > 0) {
        await goToNextPendingKiosk(pendingIds);
        return;
      }

      completeOnboarding(res.kiosk);
      router.replace('/(tabs)');
      Alert.alert(
        'Kiosk Location Confirmed! 🎉',
        Number(params.totalToSetup) > 1
          ? `All ${params.totalToSetup} of your KixCleen kiosks now have a registered location. Welcome to your owner monitoring dashboard!`
          : `Your KixCleen kiosk location has been successfully registered at ${address}, Zamboanga City. Welcome to your owner monitoring dashboard!`
      );
    } catch (err: any) {
      setIsSubmitting(false);
      console.error('Error confirming kiosk location:', err);
      setErrorMessage(err.message || 'Network error while saving location. Please verify backend connection.');
    }
  };

  const mapPreviewHeight = SCREEN_HEIGHT > 780 ? 160 : 130;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      <View style={styles.container}>
        {/* Navigation Bar */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
          >
            <Feather name="chevron-left" size={24} color="#1E293B" />
          </TouchableOpacity>
          <View style={styles.titleWrapper}>
            <Text style={styles.screenTitle}>Your kiosk&apos;s location</Text>
            <Text style={styles.screenSubtitle}>
              Review your selected installation site. Make sure everything is correct before saving.
            </Text>
            <KioskTargetBadge {...target} />
          </View>
          <View style={{ width: 36 }} />
        </View>

        {/* Scrollable Content */}
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {errorMessage && (
            <View style={styles.errorBanner}>
              <Feather name="alert-circle" size={15} color={Colors.red} />
              <Text style={styles.errorBannerText}>{errorMessage}</Text>
            </View>
          )}

          {/* B. Map Preview Card */}
          <View style={styles.mapPreviewCard}>
            <View style={styles.mapClip}>
              <InteractiveKioskMap
                initialLatitude={latitude}
                initialLongitude={longitude}
                initialAddress={address}
                initialBarangay={barangay}
                onLocationSelect={() => {}}
                height={mapPreviewHeight}
                showQuickChips={false}
                showDetailsCard={false}
              />
              {/* Touch-blocking overlay to prevent interaction */}
              <View style={styles.mapOverlay} />
            </View>
            <View style={styles.mapPreviewInfo}>
              <Feather name="map-pin" size={16} color={Colors.indigo} />
              <View style={styles.mapPreviewText}>
                <Text style={styles.mapPreviewAddress}>{address}</Text>
                <Text style={styles.mapPreviewBarangay}>
                  Brgy. {barangay}, {city}
                </Text>
              </View>
            </View>
          </View>

          {/* C. Location Details Section */}
          <View style={styles.detailsBox}>
            <DetailRow
              icon="navigation"
              label="Method"
              value={method === 'gps' ? 'GPS Detection' : 'Manual Selection'}
            />
            <DetailRow
              icon="crosshair"
              label="Latitude"
              value={latitude.toFixed(5)}
            />
            <DetailRow
              icon="crosshair"
              label="Longitude"
              value={longitude.toFixed(5)}
            />
            <DetailRow
              icon="map-pin"
              label="Address"
              value={`${address}, Brgy. ${barangay}`}
            />
          </View>

          {/* D. Clean Verification Note */}
          <View style={styles.noteCard}>
            <Text style={styles.noteTitle}>Before you confirm</Text>
            <Text style={styles.noteBody}>
              Ensure the pin accurately marks your physical installation spot. You can update your kiosk location anytime from your owner settings.
            </Text>
          </View>
        </ScrollView>

        {/* Bottom Action Section (fixed) */}
        <View style={styles.bottomSection}>
          <TouchableOpacity
            style={styles.pillButton}
            onPress={handleConfirmLocation}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.pillButtonText}>
                {settingsMode ? 'Save Location' : 'Confirm Location'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => router.back()}
            disabled={isSubmitting}
            activeOpacity={0.7}
          >
            <Text style={styles.secondaryButtonText}>Edit Location</Text>
          </TouchableOpacity>

          <View style={styles.homeIndicator} />
        </View>
      </View>
    </SafeAreaView>
  );
}

/* Reusable detail row component */
function DetailRow({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  value: string;
}) {
  return (
    <View style={detailStyles.row}>
      <View style={detailStyles.iconCircle}>
        <Feather name={icon} size={13} color={Colors.indigo} />
      </View>
      <View style={detailStyles.textBlock}>
        <Text style={detailStyles.label}>{label}</Text>
        <Text style={detailStyles.value} numberOfLines={2}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const detailStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(79, 70, 229, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: {
    flex: 1,
  },
  label: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
  },
  value: {
    fontSize: 13,
    color: '#1E293B',
    fontWeight: '600',
    lineHeight: 18,
  },
});

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.xl,
    paddingTop: 24,
    paddingBottom: Spacing.xs,
  },
  header: {
    alignItems: 'center',
    marginBottom: 14,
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
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 16,
    gap: 14,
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

  // B. Map Preview Card
  mapPreviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  mapClip: {
    overflow: 'hidden',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    position: 'relative',
  },
  mapOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    zIndex: 10,
  },
  mapPreviewInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  mapPreviewText: {
    flex: 1,
  },
  mapPreviewAddress: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 1,
  },
  mapPreviewBarangay: {
    fontSize: 12,
    color: '#64748B',
  },

  // C. Details Box
  detailsBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },

  // D. Clean Note Card (replaces AI slop callout box)
  noteCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  noteTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 4,
  },
  noteBody: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 18,
  },

  // Bottom
  bottomSection: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
    paddingBottom: Spacing.xs,
    paddingTop: 8,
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
  secondaryButton: {
    width: '100%',
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
  homeIndicator: {
    width: 134,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    marginTop: 8,
  },
});
