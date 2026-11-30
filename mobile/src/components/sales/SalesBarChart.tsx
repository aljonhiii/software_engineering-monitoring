import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, LayoutChangeEvent } from 'react-native';
import { Colors, Spacing, Typography, Shadows } from '../../constants/theme';
import { Card } from '../common/Card';
import { formatCurrency } from '../../utils/formatting';

interface SalesBarChartProps {
  labels: string[];
  data: number[];
  /** Optional paid-order count per bar (same order as `data`) */
  orders?: number[];
  title?: string;
}

const PLOT_HEIGHT = 150;
const Y_AXIS_WIDTH = 40;
const Y_LABEL_HEIGHT = 12;

/** Round a maximum up to a readable axis value (1, 2, 2.5, 5 × 10^n). */
function niceCeil(value: number): number {
  if (value <= 0) return 100;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function formatAxis(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return `₱${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₱${Math.round(value)}`;
}

/** Backend labels look like "Tue, 11/18"; split into weekday and day-of-month. */
function parseLabel(label: string): { weekday: string; day: string; full: string } {
  const [weekday, monthDay] = (label || '').split(', ');
  const day = monthDay?.split('/')[1];
  if (weekday && day) return { weekday, day, full: label };
  return { weekday: label || '', day: '', full: label || '' };
}

export function SalesBarChart({
  labels = [],
  data = [],
  orders,
  title = 'Revenue Performance',
}: SalesBarChartProps) {
  const [plotWidth, setPlotWidth] = useState(0);
  const [selected, setSelected] = useState<number>(Math.max(0, data.length - 1));

  // Re-select the latest day whenever a new period's data arrives
  useEffect(() => {
    setSelected(Math.max(0, data.length - 1));
  }, [data.length]);

  const parsed = useMemo(() => labels.map(parseLabel), [labels]);
  const total = data.reduce((sum, v) => sum + (Number(v) || 0), 0);
  const axisMax = niceCeil(Math.max(...data, 0));
  const hasData = total > 0;
  const count = data.length;
  const isDense = count > 7;

  const slot = count > 0 && plotWidth > 0 ? plotWidth / count : 0;
  const barWidth = count === 1 ? Math.min(56, slot * 0.4) : Math.max(4, Math.min(28, slot * 0.58));

  const selIdx = Math.min(selected, count - 1);
  const selValue = data[selIdx] ?? 0;
  const selOrders = orders?.[selIdx];

  const onPlotLayout = (e: LayoutChangeEvent) => setPlotWidth(e.nativeEvent.layout.width);

  return (
    <Card style={styles.card}>
      {/* Header: title + period total */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.chartTitle}>{title}</Text>
          <Text style={styles.totalValue}>{formatCurrency(total)}</Text>
        </View>
      </View>

      {/* Selected bar readout */}
      {count > 0 && (
        <View style={styles.readout}>
          <View style={styles.readoutDot} />
          <Text style={styles.readoutDay} numberOfLines={1}>
            {parsed[selIdx]?.full || '—'}
          </Text>
          <Text style={styles.readoutValue}>{formatCurrency(selValue)}</Text>
          {selOrders !== undefined && (
            <Text style={styles.readoutOrders}>
              · {selOrders} {selOrders === 1 ? 'order' : 'orders'}
            </Text>
          )}
        </View>
      )}

      {/* Plot */}
      <View style={styles.plotRow}>
        {/* Y axis labels */}
        {/* Taller than the plot by one label height so each label is centred on its gridline */}
        <View style={[styles.yAxis, { height: PLOT_HEIGHT + Y_LABEL_HEIGHT }]}>
          {[axisMax, axisMax / 2, 0].map((v, i) => (
            <Text key={i} style={styles.yLabel}>
              {formatAxis(v)}
            </Text>
          ))}
        </View>

        <View style={styles.plotArea} onLayout={onPlotLayout}>
          {/* Gridlines */}
          <View style={[StyleSheet.absoluteFill, { height: PLOT_HEIGHT }]} pointerEvents="none">
            <View style={[styles.gridLine, { top: 0 }]} />
            <View style={[styles.gridLine, { top: PLOT_HEIGHT / 2 }]} />
            <View style={[styles.gridLine, styles.baseLine, { top: PLOT_HEIGHT - 1 }]} />
          </View>

          {/* Bars */}
          <View style={[styles.barsRow, { height: PLOT_HEIGHT }]}>
            {slot > 0 &&
              data.map((raw, idx) => {
                const val = Number(raw) || 0;
                const h = val > 0 ? Math.max(4, (val / axisMax) * (PLOT_HEIGHT - 2)) : 2;
                const isSel = idx === selIdx;
                return (
                  <Pressable
                    key={idx}
                    onPress={() => setSelected(idx)}
                    style={[styles.barSlot, { width: slot }]}
                    hitSlop={{ top: 8, bottom: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={`${parsed[idx]?.full}: ${formatCurrency(val)}`}
                  >
                    <View
                      style={[
                        styles.bar,
                        {
                          width: barWidth,
                          height: h,
                          borderRadius: Math.min(6, barWidth / 2),
                          backgroundColor:
                            val <= 0 ? '#E2E8F0' : isSel ? Colors.primary : 'rgba(2, 132, 199, 0.32)',
                        },
                      ]}
                    />
                  </Pressable>
                );
              })}
          </View>

          {!hasData && (
            <View style={[styles.emptyOverlay, { height: PLOT_HEIGHT }]} pointerEvents="none">
              <Text style={styles.emptyText}>No paid orders in this period</Text>
            </View>
          )}

          {/* X axis labels */}
          <View style={styles.xRow}>
            {slot > 0 &&
              parsed.map((p, idx) => {
                const showLabel = !isDense || idx % 5 === 0 || idx === count - 1;
                const isSel = idx === selIdx;
                return (
                  <View key={idx} style={[styles.xSlot, { width: slot }]}>
                    {showLabel && (
                      <>
                        {!isDense && (
                          <Text
                            style={[styles.xWeekday, isSel && styles.xSelected]}
                            numberOfLines={1}
                          >
                            {p.weekday}
                          </Text>
                        )}
                        {/* Fixed width wider than a dense slot, centred so it can overhang its neighbours */}
                        <Text style={[styles.xDay, isSel && styles.xSelected]}>
                          {p.day || p.weekday}
                        </Text>
                      </>
                    )}
                  </View>
                );
              })}
          </View>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.small,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  chartTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
    letterSpacing: 0.2,
  },
  totalValue: {
    ...Typography.titleMedium,
    color: '#0F172A',
    marginTop: 2,
    letterSpacing: -0.4,
  },
  readout: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: Spacing.md,
    gap: 6,
    maxWidth: '100%',
  },
  readoutDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  readoutDay: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    flexShrink: 1,
  },
  readoutValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
  },
  readoutOrders: {
    fontSize: 11,
    color: '#64748B',
  },
  plotRow: {
    flexDirection: 'row',
  },
  yAxis: {
    width: Y_AXIS_WIDTH,
    justifyContent: 'space-between',
    paddingRight: 6,
    marginTop: -Y_LABEL_HEIGHT / 2,
  },
  yLabel: {
    height: Y_LABEL_HEIGHT,
    lineHeight: Y_LABEL_HEIGHT,
    fontSize: 9,
    color: '#94A3B8',
    textAlign: 'right',
    fontWeight: '500',
  },
  plotArea: {
    flex: 1,
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  baseLine: {
    backgroundColor: '#E2E8F0',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  barSlot: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  emptyOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '500',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
  },
  xRow: {
    flexDirection: 'row',
    marginTop: 6,
    minHeight: 26,
  },
  xSlot: {
    alignItems: 'center',
    overflow: 'visible',
  },
  xWeekday: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
  },
  xDay: {
    width: 28,
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '500',
    color: '#94A3B8',
  },
  xSelected: {
    color: Colors.primary,
    fontWeight: '700',
  },
});
