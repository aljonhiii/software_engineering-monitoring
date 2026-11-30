import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, BorderRadius, Shadows } from '../../constants/theme';
import { formatCurrency, formatDateTimeShort, formatRelativeTime } from '../../utils/formatting';
import { StatusBadge } from '../common/StatusBadge';

interface RecentTransactionCardProps {
  orderId: string;
  shoeType: string;
  serviceName: string;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  cleaningStatus: string;
  createdAt: string;
  kioskName?: string;
  onPress?: () => void;
}

export function RecentTransactionCard({
  orderId,
  shoeType,
  serviceName,
  totalAmount,
  paymentMethod,
  paymentStatus,
  cleaningStatus,
  createdAt,
  kioskName,
  onPress,
}: RecentTransactionCardProps) {
  // Cancelled before payment: no money collected
  const isOrderCancelled = (paymentStatus || '').toLowerCase() === 'cancelled';
  // Either the order or a paid wash was cancelled/interrupted
  const isCancelled = isOrderCancelled || (cleaningStatus || '').toLowerCase() === 'cancelled';
  const method = (paymentMethod || '').toLowerCase();
  const showMethod = !!method && method !== 'none';

  return (
    <TouchableOpacity
      style={[styles.card, isCancelled && styles.cardCancelled]}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={!onPress}
    >
      <View style={styles.leftCol}>
        <Text style={styles.orderId} numberOfLines={1}>
          #{orderId}
        </Text>
        <Text style={styles.shoeServiceText} numberOfLines={1}>
          {shoeType} <Text style={styles.serviceText}>• {serviceName}</Text>
        </Text>
        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={11} color="#94A3B8" />
          <Text style={styles.dateText} numberOfLines={1}>
            {formatDateTimeShort(createdAt)}
            <Text style={styles.timeText}> · {formatRelativeTime(createdAt)}</Text>
          </Text>
        </View>
        {/* Kiosk badge — shown when owner has multiple kiosks */}
        {!!kioskName && (
          <View style={styles.kioskBadge}>
            <Text style={styles.kioskBadgeText} numberOfLines={1}>
              {kioskName}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.rightCol}>
        <Text style={[styles.amountText, isOrderCancelled && styles.amountCancelled]}>
          {formatCurrency(totalAmount)}
        </Text>
        <View style={styles.statusRow}>
          {showMethod && !isOrderCancelled && (
            <Text style={styles.methodText}>{method.toUpperCase()}</Text>
          )}
          <StatusBadge
            status={isCancelled ? 'cancelled' : cleaningStatus}
            type="cleaning"
            size="sm"
          />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    marginBottom: Spacing.sm,
    ...Shadows.small,
  },
  cardCancelled: {
    backgroundColor: '#FBFCFD',
  },
  leftCol: {
    flex: 1,
    marginRight: Spacing.md,
  },
  orderId: {
    fontFamily: 'monospace',
    fontWeight: '700',
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 3,
  },
  timeText: {
    color: '#94A3B8',
    fontWeight: '400',
  },
  shoeServiceText: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '500',
  },
  serviceText: {
    color: '#64748B',
    fontWeight: '400',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  dateText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
    flexShrink: 1,
  },
  kioskBadge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: BorderRadius.full,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  kioskBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#1D4ED8',
    letterSpacing: 0.1,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  amountText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  amountCancelled: {
    color: '#94A3B8',
    textDecorationLine: 'line-through',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  methodText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
    letterSpacing: 0.3,
  },
});
