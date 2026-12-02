import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { KioskLocationTarget, isSettingsMode } from '../../utils/kioskLocationFlow';

/**
 * Shows which kiosk the location flow is setting up in plain natural text:
 * - Single kiosk (or settings mode): "KixCleen Vendo #1"
 * - Multiple kiosks during setup: "Kiosk 1 of 2: KixCleen Vendo #1"
 */
export function KioskTargetBadge({ kioskId, kioskName, stepIndex, totalToSetup, mode }: KioskLocationTarget) {
  if (!kioskId && !kioskName) return null;

  const settings = isSettingsMode(mode);
  const step = Number(stepIndex);
  const total = Number(totalToSetup);
  const displayName = kioskName?.trim() || kioskId || '';
  const showStepCount = !settings && step > 0 && total > 1;

  return (
    <View style={styles.badge}>
      <Feather name={settings ? 'edit-3' : 'map-pin'} size={12} color="#64748B" />
      <Text style={styles.text} numberOfLines={2}>
        {showStepCount ? (
          <>
            <Text style={styles.lead}>{`Kiosk ${step} of ${total}: `}</Text>
            {displayName}
          </>
        ) : (
          <Text style={styles.lead}>{displayName}</Text>
        )}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    maxWidth: '100%',
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#262727',
  },
  text: {
    flexShrink: 1,
    fontSize: 14,
    color: '#64748B',
  },
  lead: {
    fontWeight: '600',
    color: '#3b3d41',
  },
});
