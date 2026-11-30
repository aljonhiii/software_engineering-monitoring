import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Shadows, Spacing } from '../../constants/theme';
import { HardwarePartCategory, HardwarePartHealth } from '../../types';

const GROUPS: { category: HardwarePartCategory; title: string }[] = [
  { category: 'control', title: 'Control & Power' },
  { category: 'actuators', title: 'Fluid & Air Actuators' },
  { category: 'io', title: 'Safety & Payment I/O' },
];

const PART_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  esp32: 'hardware-chip-outline',
  relayModule: 'git-network-outline',
  powerSupply: 'flash-outline',
  disinfectantPump: 'water-outline',
  deodorizerPump: 'water-outline',
  mistNozzles: 'rainy-outline',
  dcFan: 'sync-outline',
  heatingElement: 'thermometer-outline',
  doorLock: 'lock-closed-outline',
  coinAcceptor: 'cash-outline',
  qrScanner: 'qr-code-outline',
  disinfectantReservoir: 'beaker-outline',
  deodorizerReservoir: 'beaker-outline',
};

/** emerald >= 80, amber 50-79, rose < 50 */
export function healthTone(percent: number) {
  if (percent >= 80) return { bar: '#10B981', text: '#047857', bg: '#ECFDF5', label: 'Optimal' };
  if (percent >= 50) return { bar: '#F59E0B', text: '#B45309', bg: '#FFFBEB', label: 'Attention' };
  return { bar: '#F43F5E', text: '#BE123C', bg: '#FFF1F2', label: 'Critical' };
}

function PartRow({ part, last }: { part: HardwarePartHealth; last: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(part.healthPercent)));
  const tone = healthTone(pct);
  return (
    <View
      style={[styles.row, last && styles.rowLast]}
      accessible
      accessibilityLabel={`${part.name}, ${pct} percent, ${tone.label}`}
    >
      <View style={[styles.iconTile, { backgroundColor: tone.bg }]}>
        <Ionicons name={PART_ICONS[part.key] ?? 'construct-outline'} size={18} color={tone.text} />
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <View style={styles.nameCol}>
            <Text style={styles.partName} numberOfLines={1}>
              {part.name}
            </Text>
            <Text style={styles.metric} numberOfLines={1}>
              {part.metricLabel}
            </Text>
          </View>
          <View style={styles.rightCol}>
            <Text style={[styles.pct, { color: tone.text }]}>{pct}%</Text>
            <View style={[styles.badge, { backgroundColor: tone.bg }]}>
              <Text style={[styles.badgeText, { color: tone.text }]}>{tone.label}</Text>
            </View>
          </View>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%`, backgroundColor: tone.bar }]} />
        </View>
      </View>
    </View>
  );
}

/** HARDWARE PARTS HEALTH section: every reported part grouped by subsystem. */
export function PartsHealthSection({ parts }: { parts?: HardwarePartHealth[] }) {
  if (!parts || parts.length === 0) return null;
  return (
    <View>
      {GROUPS.map((group) => {
        const list = parts.filter((p) => p.category === group.category);
        if (list.length === 0) return null;
        const worst = Math.min(...list.map((p) => p.healthPercent));
        const tone = healthTone(worst);
        return (
          <View key={group.category} style={styles.card}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle}>{group.title}</Text>
              <View style={[styles.groupPill, { backgroundColor: tone.bg }]}>
                <View style={[styles.groupDot, { backgroundColor: tone.bar }]} />
                <Text style={[styles.groupPillText, { color: tone.text }]}>
                  {list.length} parts · lowest {Math.round(worst)}%
                </Text>
              </View>
            </View>
            {list.map((part, i) => (
              <PartRow key={part.key} part={part} last={i === list.length - 1} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.cardLarge,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xs,
    marginBottom: Spacing.sm,
    ...Shadows.small,
  },
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
    gap: Spacing.sm,
  },
  groupTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  groupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  groupDot: { width: 6, height: 6, borderRadius: 3 },
  groupPillText: { fontSize: 10, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  rowLast: { borderBottomWidth: 0 },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  nameCol: { flex: 1 },
  partName: { fontSize: 13, fontWeight: '600', color: '#0F172A' },
  metric: { fontSize: 11, color: '#64748B', marginTop: 1 },
  rightCol: { alignItems: 'flex-end', gap: 3 },
  pct: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#F1F5F9', marginTop: 7, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
