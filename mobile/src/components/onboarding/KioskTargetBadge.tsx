import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../constants/theme';
import { KioskLocationTarget, isSettingsMode } from '../../utils/kioskLocationFlow';

/**
 * Shows which kiosk the location flow is setting up, e.g.
 * "Kiosk 1 of 2 • KIOSK-OWNER-01 — Station 1" (onboarding) or "Kiosk • KIOSK-OWNER-02 — Station 2" (settings).
 */
export function KioskTargetBadge({ kioskId, kioskName, stepIndex, totalToSetup, mode }: KioskLocationTarget) {
  if (!kioskId) return null;

  const settings = isSettingsMode(mode);
  const step = Number(stepIndex);
  const total = Number(totalToSetup);
  const lead = settings
    ? 'Kiosk'
    : step > 0 && total > 0
    ? `Kiosk ${step} of ${total}`
    : 'Kiosk';
  const showName = Boolean(kioskName && kioskName !== kioskId);

  return (
    <View style={styles.badge}>
      <Feather name={settings ? 'edit-3' : 'map-pin'} size={12} color={Colors.indigo} />
      <Text style={styles.text} numberOfLines={2}>
        <Text style={styles.lead}>{lead}</Text>
        {` • ${kioskId}${showName ? ` — ${kioskName}` : ''}`}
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
    fontSize: 11.5,
    color: '#334155',
  },
  lead: {
    fontWeight: '700',
    color: Colors.indigo,
  },
});
