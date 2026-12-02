import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Share,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, BorderRadius, Shadows } from '../../constants/theme';
import { Transaction } from '../../types';
import { formatCurrency, formatDate } from '../../utils/formatting';
import { StatusBadge } from './StatusBadge';

interface DigitalReceiptModalProps {
  visible: boolean;
  onClose: () => void;
  transaction: Transaction | null;
}

export function DigitalReceiptModal({
  visible,
  onClose,
  transaction,
}: DigitalReceiptModalProps) {
  if (!transaction) return null;

  const subtotal = transaction.basePrice + (transaction.addonsPrice || 0);

  const handleShare = async () => {
    try {
      await Share.share({
        title: `Receipt #${transaction.orderId}`,
        message: `KIXCLEEN OFFICIAL RECEIPT\nOrder: #${transaction.orderId}\nKiosk: ${transaction.kioskName || transaction.kioskId}\nService: ${transaction.serviceName} (${transaction.shoeType})\nTotal: ${formatCurrency(transaction.totalAmount)}\nStatus: ${transaction.paymentStatus.toUpperCase()}\nRef: ${transaction.paymentRef || 'Coin Slot'}\nDate: ${formatDate(transaction.createdAt)}`,
      });
    } catch (err: any) {
      console.warn('Share error:', err.message);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          {/* Top Actions Bar */}
          <View style={styles.topActionsRow}>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={20} color="#0F172A" />
              <Text style={styles.closeBtnText}>Close</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.shareBtn}
              onPress={handleShare}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="share-outline" size={18} color="#0F172A" />
              <Text style={styles.shareBtnText}>Share</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.receiptScroll}
          >
            {transaction.paymentStatus !== 'cancelled' && transaction.cleaningStatus === 'cancelled' && (
              <View style={[styles.cancelledBanner, styles.interruptedBanner]}>
                <Ionicons name="warning-outline" size={18} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.cancelledTitle}>Wash interrupted — cancelled</Text>
                  <Text style={styles.cancelledText}>
                    The wash stopped before it finished (the kiosk was closed, reloaded or left the
                    cleaning screen). Payment of {formatCurrency(transaction.totalAmount)} was already
                    collected, so the customer may need a refund or a re-wash.
                  </Text>
                </View>
              </View>
            )}

            {transaction.paymentStatus === 'cancelled' && (
              <View style={styles.cancelledBanner}>
                <Ionicons name="close-circle-outline" size={18} color="#475569" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.cancelledTitle}>Order cancelled at the kiosk</Text>
                  <Text style={styles.cancelledText}>
                    The customer cancelled this order before payment was completed. No revenue was
                    recorded and no cleaning cycle ran.
                  </Text>
                </View>
              </View>
            )}

            {/* Receipt Top Header */}
            <View style={styles.receiptHeader}>
              <Text style={styles.brandTitle}>KIXCLEEN</Text>
              <Text style={styles.brandSubtitle}>AUTOMATED SHOE CARE SYSTEM</Text>
              <View style={styles.receiptTypePill}>
                <Text style={styles.receiptTypePillText}>OFFICIAL RECEIPT</Text>
              </View>
            </View>

            {/* Order ID & Time */}
            <View style={styles.receiptMetaBlock}>
              <Text style={styles.orderIdLabel}>RECEIPT / ORDER ID</Text>
              <Text style={styles.orderIdValue}>#{transaction.orderId}</Text>
              <Text style={styles.dateValue}>{formatDate(transaction.createdAt)}</Text>
            </View>

            {/* Dashed Separator */}
            <View style={styles.dashedDivider} />

            {/* Kiosk Terminal Information */}
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTag}>TERMINAL CONTEXT</Text>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Kiosk Machine</Text>
                <Text style={styles.receiptValueBold}>
                  {transaction.kioskName || transaction.kioskId}
                </Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Terminal ID</Text>
                <Text style={[styles.receiptValue, styles.monoText]}>
                  {transaction.kioskId}
                </Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Location</Text>
                <Text style={styles.receiptValue}>
                  {transaction.kioskLocation || 'Ground Floor Lobby'}
                </Text>
              </View>
            </View>

            {/* Dashed Separator */}
            <View style={styles.dashedDivider} />

            {/* Cleaning Service Specifications */}
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTag}>CLEANING SPECIFICATIONS</Text>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Shoe Category</Text>
                <Text style={styles.receiptValueBold}>{transaction.shoeType}</Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Cleaning Service </Text>
                <Text style={styles.receiptValueBold}>{transaction.serviceName}</Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Base Service Price</Text>
                <Text style={styles.receiptValue}>{formatCurrency(transaction.basePrice)}</Text>
              </View>

              {/* Add-ons itemization */}
              {transaction.addons && transaction.addons.length > 0 && (
                <View style={styles.addonsListBlock}>
                  <Text style={styles.addonsHeading}>Selected Add-ons:</Text>
                  {transaction.addons.map((addon, idx) => (
                    <View key={idx} style={styles.addonItemRow}>
                      <Text style={styles.addonItemName}>+ {addon.name}</Text>
                      <Text style={styles.addonItemPrice}>+{formatCurrency(addon.price)}</Text>
                    </View>
                  ))}
                </View>
              )}

              <View style={[styles.receiptRow, { marginTop: 6 }]}>
                <Text style={styles.receiptLabel}>Subtotal</Text>
                <Text style={styles.receiptValue}>{formatCurrency(subtotal)}</Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Convenience / Platform Fee</Text>
                <Text style={styles.receiptValue}>₱0.00</Text>
              </View>
            </View>

            {/* Double Dashed Separator for Total */}
            <View style={styles.doubleDashedDivider} />

            {/* Total Paid Block */}
            <View style={styles.totalBlock}>
              <Text style={styles.totalLabel}>
                {transaction.paymentStatus === 'cancelled' ? 'ORDER TOTAL (NOT PAID)' : 'TOTAL AMOUNT PAID'}
              </Text>
              <Text style={styles.totalValue}>{formatCurrency(transaction.totalAmount)}</Text>
            </View>

            {/* Double Dashed Separator */}
            <View style={styles.doubleDashedDivider} />

            {/* Payment & Wash Cycle Audit */}
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTag}>PAYMENT & AUDIT VERIFICATION</Text>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Payment Channel</Text>
                <Text style={styles.receiptValueBold}>
                  {!transaction.paymentMethod || transaction.paymentMethod === 'none'
                    ? 'NOT SELECTED'
                    : transaction.paymentMethod.toUpperCase()}
                </Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Payment Status</Text>
                <StatusBadge status={transaction.paymentStatus} type="payment" size="sm" />
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Reference No.</Text>
                <Text style={[styles.receiptValue, styles.monoText]}>
                  {transaction.paymentRef ||
                    (transaction.paymentStatus === 'cancelled' ? 'None (cancelled)' : 'N/A (Coin Slot)')}
                </Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>Wash Cycle Status</Text>
                <StatusBadge status={transaction.cleaningStatus} type="cleaning" size="sm" />
              </View>
              {transaction.completedAt && (
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Cycle Finished</Text>
                  <Text style={styles.receiptValue}>{formatDate(transaction.completedAt)}</Text>
                </View>
              )}
            </View>

            {/* Dashed Separator */}
            <View style={styles.dashedDivider} />

            {/* Receipt Footer / Barcode Effect */}
            <View style={styles.receiptFooter}>
              <Text style={styles.barcodeText}>
                * K I X - {transaction.orderId.replace(/[^0-9]/g, '').slice(-8) || '20261109'} *
              </Text>
              <Text style={styles.footerNote}>
                Thank you for trusting KixCleen Automated Shoe Care!
              </Text>
              <Text style={styles.footerSubNote}>
                Automated telemetry recorded • Valid audit proof
              </Text>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  interruptedBanner: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  cancelledTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 2,
  },
  cancelledText: {
    fontSize: 12,
    lineHeight: 17,
    color: '#475569',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  modalContent: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.cardLarge,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    ...Shadows.medium,
  },
  topActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  closeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  shareBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  receiptScroll: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  receiptHeader: {
    alignItems: 'center',
    paddingBottom: Spacing.sm,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 2,
    color: '#0F172A',
  },
  brandSubtitle: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1,
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  receiptTypePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: BorderRadius.pill,
    marginTop: 8,
  },
  receiptTypePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
    letterSpacing: 0.5,
  },
  receiptMetaBlock: {
    alignItems: 'center',
    marginVertical: Spacing.sm,
  },
  orderIdLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  orderIdValue: {
    fontFamily: 'monospace',
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
    textAlign: 'center',
  },
  dateValue: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 3,
    textAlign: 'center',
  },
  dashedDivider: {
    borderBottomWidth: 1,
    borderColor: '#CBD5E1',
    borderStyle: 'dashed',
    marginVertical: Spacing.md,
  },
  doubleDashedDivider: {
    borderBottomWidth: 2,
    borderColor: '#0F172A',
    borderStyle: 'dashed',
    marginVertical: Spacing.md,
  },
  sectionBlock: {
    gap: 7,
  },
  sectionTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  receiptLabel: {
    fontSize: 12,
    lineHeight: 17,
    color: '#64748B',
    flexShrink: 0,
    maxWidth: '46%',
  },
  receiptValue: {
    fontSize: 12,
    lineHeight: 17,
    color: '#0F172A',
    textAlign: 'right',
    flex: 1,
    flexShrink: 1,
  },
  receiptValueBold: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'right',
    flex: 1,
    flexShrink: 1,
  },
  monoText: {
    fontFamily: 'monospace',
    fontWeight: '600',
  },
  addonsListBlock: {
    backgroundColor: '#F8FAFC',
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginTop: 4,
    marginBottom: 4,
    gap: 4,
  },
  addonsHeading: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  addonItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingLeft: 6,
  },
  addonItemName: {
    fontSize: 11,
    lineHeight: 16,
    color: '#64748B',
    flex: 1,
    flexShrink: 1,
  },
  addonItemPrice: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '600',
    color: '#0F172A',
    flexShrink: 0,
  },
  totalBlock: {
    alignItems: 'center',
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1,
    textAlign: 'center',
    marginBottom: 1,
  },
  totalValue: {
    fontSize: 32,
    lineHeight: 32,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: -0.5,
    includeFontPadding: false,
    textAlign: 'center',
  },
  receiptFooter: {
    alignItems: 'center',
    paddingTop: Spacing.xs,
    gap: 2,
  },
  barcodeText: {
    fontFamily: 'monospace',
    fontSize: 14,
    letterSpacing: 4,
    color: '#94A3B8',
    fontWeight: '600',
    marginVertical: 4,
    textAlign: 'center',
  },
  footerNote: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    textAlign: 'center',
  },
  footerSubNote: {
    fontSize: 10,
    color: '#94A3B8',
    textAlign: 'center',
  },
});
