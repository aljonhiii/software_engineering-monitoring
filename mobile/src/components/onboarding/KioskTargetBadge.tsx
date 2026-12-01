import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../constants/theme';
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
      <Feather name={settings ? 'edit-3' : 'map-pin'} size={12} color={Colors.indigo} />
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
    backgroundColor: 'rgba(79, 70, 229, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(79, 70, 229, 0.18)',
  },
  text: {
    flexShrink: 1,
    fontSize: 12,
    color: '#334155',
  },
  lead: {
    fontWeight: '600',
    color: Colors.indigo,
  },
});
