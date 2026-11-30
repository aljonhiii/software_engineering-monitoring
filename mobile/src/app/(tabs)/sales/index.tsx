import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows } from '../../../constants/theme';
import { getSalesReportsApi } from '../../../api/salesApi';
import { getMachineStatusApi } from '../../../api/machineApi';
import { SalesReport, KioskMachine } from '../../../types';
import { formatCurrency } from '../../../utils/formatting';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { Card } from '../../../components/common/Card';
import { SalesBarChart } from '../../../components/sales/SalesBarChart';
import { LoadingView } from '../../../components/common/LoadingView';

type Period = 'day' | 'week' | 'month';

const PERIOD_LABELS: Record<Period, string> = {
  day: 'Today',
  week: 'Past 7 Days',
  month: 'Past 30 Days',
};

const CHART_TITLES: Record<Period, string> = {
  day: 'Revenue today',
  week: 'Revenue · last 7 days',
  month: 'Revenue · last 30 days',
};

const SHOE_COLORS = ['#4F46E5', '#0284C7', '#00B89C', '#F59E0B'];
const SERVICE_COLORS = ['#0284C7', '#00B89C', '#8B5CF6', '#F59E0B'];

export default function SalesScreen() {
  const [period, setPeriod] = useState<Period>('week');
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetching, setFetching] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Kiosk filter state
  const [kiosks, setKiosks] = useState<KioskMachine[]>([]);
  const [selectedKioskId, setSelectedKioskId] = useState<string | null>(null); // null = All Kiosks
  const [isKioskPickerOpen, setIsKioskPickerOpen] = useState<boolean>(false);

  // Fetch available kiosks for filtering
  useEffect(() => {
    let isMounted = true;
    getMachineStatusApi()
      .then((res) => {
        if (isMounted && res.success && Array.isArray(res.kiosks)) {
          setKiosks(res.kiosks);
        }
      })
      .catch((err) => console.warn('[Sales] Kiosks load error:', err.message));
    return () => {
      isMounted = false;
    };
  }, []);

  const fetchReports = useCallback(async () => {
    setFetching(true);
    try {
      const res = await getSalesReportsApi(period, selectedKioskId);
      if (res && res.summary) {
        setReport(res);
        setErrorMessage(null);
      } else {
        setErrorMessage('The server returned an empty report.');
      }
    } catch (err: any) {
      console.warn('[Sales] Error:', err.message);
      setErrorMessage(err.message || 'Could not load sales reports.');
    } finally {
      setLoading(false);
      setRefreshing(false);
      setFetching(false);
    }
  }, [period, selectedKioskId]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchReports();
  };

  const selectedKioskName = selectedKioskId
    ? (kiosks.find((k) => k.id === selectedKioskId)?.name || selectedKioskId)
    : 'All Kiosks';

  if (loading && !report) {
    return <LoadingView message="Calculating revenue and sales analytics..." />;
  }

  // Figures for the selected period, derived from the chart series
  const chartData = report?.chart.datasets[0]?.data || [];
  const chartOrders = report?.chart.orders;
  const periodRevenue = chartData.reduce((sum, v) => sum + (Number(v) || 0), 0);
  const periodOrders = chartOrders ? chartOrders.reduce((sum, v) => sum + (Number(v) || 0), 0) : null;
  const periodAvg = periodOrders ? periodRevenue / periodOrders : 0;

  const totalOrders = report?.summary.totalOrders ?? 0;

  const renderBreakdown = (
    entries: Record<string, number> | undefined,
    colors: string[],
    unit: (n: number) => string,
    emptyLabel: string
  ) => {
    const rows = Object.entries(entries || {}).sort((a, b) => b[1] - a[1]);
    if (rows.length === 0) {
      return <Text style={styles.emptyText}>{emptyLabel}</Text>;
    }
    return rows.map(([name, count], i) => {
      const pct = totalOrders > 0 ? Math.round((count / totalOrders) * 100) : 0;
      const color = colors[i % colors.length];
      return (
        <View key={name} style={[styles.breakdownItem, i === rows.length - 1 && { marginBottom: 0 }]}>
          <View style={styles.itemTitleRow}>
            <View style={styles.itemNameWrap}>
              <View style={[styles.itemDot, { backgroundColor: color }]} />
              <Text style={styles.itemName} numberOfLines={1}>
                {name}
              </Text>
            </View>
            <Text style={styles.itemCount}>
              {unit(count)} <Text style={styles.itemPct}>{pct}%</Text>
            </Text>
          </View>
          <View style={styles.itemTrack}>
            <View style={[styles.itemFill, { width: `${pct}%`, backgroundColor: color }]} />
          </View>
        </View>
      );
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScreenHeader
        title="Sales & Analytics"
        subtitle="Business performance & revenue reports"
        onRefresh={onRefresh}
        isRefreshing={refreshing}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
      >
        {/* Plain Kiosk Dropdown Filter Button (No color) */}
        {kiosks.length > 1 && (
          <View style={styles.kioskFilterRow}>
            <TouchableOpacity
              style={styles.kioskDropdownBtn}
              onPress={() => setIsKioskPickerOpen(true)}
              activeOpacity={0.7}
            >
              <View style={styles.kioskDropdownLeft}>
                <Ionicons name="storefront-outline" size={14} color="#475569" />
                <Text style={styles.kioskDropdownLabel} numberOfLines={1} ellipsizeMode="tail">
                  {selectedKioskName}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={14} color="#64748B" />
            </TouchableOpacity>
            {selectedKioskId && (
              <TouchableOpacity
                style={styles.clearKioskFilterBtn}
                onPress={() => setSelectedKioskId(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.7}
              >
                <Ionicons name="close-circle" size={13} color="#64748B" />
                <Text style={styles.clearKioskFilterText}>All</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Period Selector */}
        <View style={styles.periodRow}>
          {(['day', 'week', 'month'] as const).map((p) => {
            const isSelected = period === p;
            return (
              <TouchableOpacity
                key={p}
                style={[styles.periodTab, isSelected && styles.periodTabActive]}
                onPress={() => setPeriod(p)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text style={[styles.periodTabText, isSelected && styles.periodTabTextActive]}>
                  {PERIOD_LABELS[p]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Error state */}
        {errorMessage && (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>
                {report ? 'Showing the last loaded report' : 'Reports could not be loaded'}
              </Text>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
            <TouchableOpacity onPress={fetchReports} style={styles.retryBtn} activeOpacity={0.7}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {report && (
          <View style={fetching && !refreshing ? styles.dimmed : undefined}>
            {/* Revenue chart */}
            <SalesBarChart
              labels={report.chart.labels || []}
              data={chartData}
              orders={chartOrders}
              title={CHART_TITLES[period]}
            />

            {/* Selected period KPIs */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeader}>{PERIOD_LABELS[period]}</Text>
              {fetching && !refreshing && <ActivityIndicator size="small" color={Colors.primary} />}
            </View>
            <Card style={styles.kpiCard}>
              <View style={styles.kpiCol}>
                <View style={[styles.kpiIcon, { backgroundColor: 'rgba(2, 132, 199, 0.1)' }]}>
                  <Ionicons name="cash-outline" size={15} color={Colors.primary} />
                </View>
                <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit>
                  {formatCurrency(periodRevenue)}
                </Text>
                <Text style={styles.kpiLabel}>Revenue</Text>
              </View>
              <View style={styles.kpiDivider} />
              <View style={styles.kpiCol}>
                <View style={[styles.kpiIcon, { backgroundColor: 'rgba(0, 184, 156, 0.12)' }]}>
                  <Ionicons name="checkmark-done-outline" size={15} color="#00A88E" />
                </View>
                <Text style={styles.kpiValue} numberOfLines={1}>
                  {periodOrders ?? '—'}
                </Text>
                <Text style={styles.kpiLabel}>Paid cleans</Text>
              </View>
              <View style={styles.kpiDivider} />
              <View style={styles.kpiCol}>
                <View style={[styles.kpiIcon, { backgroundColor: 'rgba(79, 70, 229, 0.1)' }]}>
                  <Ionicons name="pricetag-outline" size={15} color="#4F46E5" />
                </View>
                <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit>
                  {periodOrders ? formatCurrency(periodAvg) : '—'}
                </Text>
                <Text style={styles.kpiLabel}>Avg order</Text>
              </View>
            </Card>

            {/* All-time totals */}
            <Text style={styles.sectionHeader}>All time</Text>
            <Card style={styles.allTimeCard}>
              <View style={styles.allTimeRow}>
                <Text style={styles.allTimeLabel}>Total revenue</Text>
                <Text style={styles.allTimeValue}>{formatCurrency(report.summary.totalRevenue)}</Text>
              </View>
              <View style={styles.rowDivider} />
              <View style={styles.allTimeRow}>
                <Text style={styles.allTimeLabel}>Paid cleans</Text>
                <Text style={styles.allTimeValue}>{report.summary.totalOrders}</Text>
              </View>
              <View style={styles.rowDivider} />
              <View style={styles.allTimeRow}>
                <Text style={styles.allTimeLabel}>Average order value</Text>
                <Text style={styles.allTimeValue}>
                  {formatCurrency(report.summary.averageOrderValue)}
                </Text>
              </View>
            </Card>

            {/* Shoe categories */}
            <Text style={styles.sectionHeader}>Shoe categories · all time</Text>
            <Card style={styles.breakdownCard}>
              {renderBreakdown(
                report.breakdowns.byShoeType,
                SHOE_COLORS,
                (n) => `${n} ${n === 1 ? 'pair' : 'pairs'}`,
                'No shoe category data recorded yet.'
              )}
            </Card>

            {/* Services */}
            <Text style={styles.sectionHeader}>Service preferences · all time</Text>
            <Card style={styles.breakdownCard}>
              {renderBreakdown(
                report.breakdowns.byService,
                SERVICE_COLORS,
                (n) => `${n} ${n === 1 ? 'order' : 'orders'}`,
                'No service data recorded yet.'
              )}
            </Card>
          </View>
        )}
      </ScrollView>

      {/* Kiosk Selection Modal */}
      <Modal
        visible={isKioskPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsKioskPickerOpen(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setIsKioskPickerOpen(false)}>
          <View style={styles.pickerModal}>
            <Text style={styles.pickerTitle}>FILTER BY KIOSK</Text>

            {/* All Kiosks (Default) */}
            <TouchableOpacity
              style={[
                styles.pickerOption,
                !selectedKioskId && styles.pickerOptionActive,
              ]}
              onPress={() => {
                setSelectedKioskId(null);
                setIsKioskPickerOpen(false);
              }}
              activeOpacity={0.7}
            >
              <Ionicons
                name="layers-outline"
                size={18}
                color={!selectedKioskId ? '#0F172A' : '#64748B'}
              />
              <View style={styles.pickerOptionInfo}>
                <Text
                  style={[
                    styles.pickerOptionName,
                    !selectedKioskId && styles.pickerOptionTextActive,
                  ]}
                >
                  All Kiosks (Aggregate)
                </Text>
                <Text style={styles.pickerOptionSub}>
                  Combined revenue across {kiosks.length} units
                </Text>
              </View>
              {!selectedKioskId && (
                <Ionicons name="checkmark-circle" size={18} color="#0F172A" />
              )}
            </TouchableOpacity>

            {/* Individual Kiosks */}
            {kiosks.map((k) => {
              const isSelected = selectedKioskId === k.id;
              return (
                <TouchableOpacity
                  key={k.id}
                  style={[
                    styles.pickerOption,
                    isSelected && styles.pickerOptionActive,
                  ]}
                  onPress={() => {
                    setSelectedKioskId(k.id);
                    setIsKioskPickerOpen(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="storefront-outline"
                    size={18}
                    color={isSelected ? '#0F172A' : '#64748B'}
                  />
                  <View style={styles.pickerOptionInfo}>
                    <Text
                      style={[
                        styles.pickerOptionName,
                        isSelected && styles.pickerOptionTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {k.name}
                    </Text>
                    <Text style={styles.pickerOptionSub} numberOfLines={1}>
                      {k.city || k.location || k.id}
                    </Text>
                  </View>
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={18} color="#0F172A" />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: 110,
  },
  dimmed: {
    opacity: 0.55,
  },
  kioskFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    marginBottom: Spacing.sm,
  },
  kioskDropdownBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: BorderRadius.pill,
    paddingHorizontal: 12,
    height: 40,
    ...Shadows.small,
  },
  kioskDropdownLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 6,
  },
  kioskDropdownLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
  },
  clearKioskFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: BorderRadius.pill,
    paddingHorizontal: 10,
    height: 40,
    ...Shadows.small,
  },
  clearKioskFilterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  periodRow: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.pill,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 3,
    marginBottom: Spacing.md,
    gap: 3,
    ...Shadows.small,
  },
  periodTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: BorderRadius.pill,
  },
  periodTabActive: {
    backgroundColor: '#0F172A',
  },
  periodTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  periodTabTextActive: {
    color: '#FFFFFF',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7F1D1D',
  },
  errorText: {
    fontSize: 12,
    color: '#991B1B',
    marginTop: 2,
  },
  retryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: Spacing.xs + 2,
    marginTop: Spacing.sm,
  },
  kpiCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.md,
    ...Shadows.small,
  },
  kpiCol: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  kpiLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  kpiDivider: {
    width: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 4,
  },
  allTimeCard: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.md,
    ...Shadows.small,
  },
  allTimeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
  },
  allTimeLabel: {
    fontSize: 13,
    color: '#475569',
  },
  allTimeValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  breakdownCard: {
    padding: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.md,
    ...Shadows.small,
  },
  breakdownItem: {
    marginBottom: Spacing.md,
  },
  itemTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  itemNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  itemDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
    flexShrink: 1,
  },
  itemCount: {
    fontSize: 12,
    color: '#64748B',
  },
  itemPct: {
    fontWeight: '700',
    color: '#0F172A',
  },
  itemTrack: {
    height: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
    overflow: 'hidden',
  },
  itemFill: {
    height: '100%',
    borderRadius: 4,
  },
  emptyText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginVertical: Spacing.md,
  },
  // Modal Picker Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  pickerModal: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.cardLarge,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Shadows.medium,
  },
  pickerTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.8,
    marginBottom: Spacing.md,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.md,
    marginBottom: 4,
    gap: Spacing.sm,
  },
  pickerOptionActive: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  pickerOptionInfo: {
    flex: 1,
  },
  pickerOptionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  pickerOptionTextActive: {
    color: '#0F172A',
    fontWeight: '700',
  },
  pickerOptionSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
});
