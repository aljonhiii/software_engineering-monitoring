/**
 * Kiosk Monitoring & Telemetry Integration Service.
 * Connects the KixCleen Kiosk App to the KixCleen Monitoring & Management Backend,
 * transmitting transaction records, cleaning cycle updates, and ESP32 telemetry heartbeats.
 */

import { AppConfig, calculateServicesPrice, describeServices } from '../constants';
import {
  ActiveLane,
  CleaningService,
  PaymentMethod,
  ServiceAddon,
  ShoeCategory,
} from '../types';

interface RecordTransactionParams {
  orderId: string;
  shoeCategory?: ShoeCategory | null;
  services?: CleaningService[];
  addons?: ServiceAddon[];
  totalPrice: number;
  paymentMethod: PaymentMethod | null;
  transactionId?: string | null;
  channel?: string;
}

interface TelemetryParams {
  doorLocked?: boolean;
  currentOrderId?: string | null;
  currentActivity?: string;
  status?: 'online' | 'busy' | 'offline';
  /** Lane running right now; only this lane's parts are consumed / worn. */
  activeLane?: ActiveLane;
}

/** The shared 13-part Shoe Care Station contract (same keys as the backend). */
export type HardwarePartKey =
  | 'disinfectantReservoir'
  | 'deodorizerReservoir'
  | 'esp32'
  | 'relayModule'
  | 'powerSupply'
  | 'disinfectantPump'
  | 'deodorizerPump'
  | 'mistNozzles'
  | 'dcFan'
  | 'heatingElement'
  | 'doorLock'
  | 'coinAcceptor'
  | 'qrScanner';

interface PartReading {
  key: HardwarePartKey;
  healthPercent: number;
}

/**
 * Simulated wear per heartbeat (about one per second) while a lane runs.
 * A 2-minute lane uses roughly 2% of its tank; actuators wear far more slowly.
 */
const LANE_WEAR: Record<'S' | 'D' | 'dryer', Partial<Record<HardwarePartKey, number>>> = {
  S: { disinfectantReservoir: 0.018, disinfectantPump: 0.002, mistNozzles: 0.001 },
  D: { deodorizerReservoir: 0.018, deodorizerPump: 0.002, mistNozzles: 0.001 },
  dryer: { dcFan: 0.002, heatingElement: 0.003 },
};

/**
 * Last part readings the backend confirmed. Synced from every heartbeat response so refills or
 * demo adjustments made in the Web Admin are picked up, and only parts this kiosk actually
 * uses get new values (other parts are never overwritten with stale numbers).
 */
const partsHealth: Partial<Record<HardwarePartKey, number>> = {};

function syncPartsFromBackend(kiosk: unknown): void {
  const list = (kiosk as { partsHealth?: PartReading[] } | null)?.partsHealth;
  if (!Array.isArray(list)) return;
  for (const part of list) {
    if (part && typeof part.healthPercent === 'number') {
      partsHealth[part.key] = part.healthPercent;
    }
  }
}

function normalizePaymentMethod(params: RecordTransactionParams): string {
  if (params.paymentMethod === 'ewallet') {
    const ch = (params.channel || '').toLowerCase();
    const ref = (params.transactionId || '').toLowerCase();
    return ch.includes('maya') || ref.includes('maya') ? 'maya' : 'gcash';
  }
  return params.paymentMethod === 'coins' ? 'coins' : 'cash';
}

/** Multi-service order body shared by paid and cancelled transactions. */
function buildOrderPayload(params: RecordTransactionParams) {
  const services = params.services || [];
  const servicesList = services.map((s) => ({ id: s.id, name: s.name, price: s.price }));
  const addonsList = (params.addons || []).map((a) => ({ id: a.id, name: a.name, price: a.price }));
  const basePrice = calculateServicesPrice(services);
  const addonsPrice = addonsList.reduce((sum, a) => sum + a.price, 0);
  return {
    orderId: params.orderId,
    kioskId: AppConfig.kioskId,
    shoeType: params.shoeCategory?.name || 'Other Shoes',
    services: servicesList,
    serviceTier: services.map((s) => s.id).join('+'),
    serviceName: describeServices(services),
    addons: addonsList,
    basePrice,
    addonsPrice,
    totalAmount: params.totalPrice,
  };
}

async function postTransaction(payload: object, label: string): Promise<boolean> {
  const response = await fetch(`${AppConfig.apiBaseUrl}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errText = await response.text();
    console.warn(`[MonitoringService] Backend rejected ${label}:`, errText);
    return false;
  }
  return true;
}

/**
 * Report a newly paid kiosk transaction to the monitoring backend.
 * Real-time updates dashboard revenue, payment methods ledger, and recent orders stream.
 */
export async function recordKioskTransaction(params: RecordTransactionParams): Promise<boolean> {
  try {
    const payload = {
      ...buildOrderPayload(params),
      paymentMethod: normalizePaymentMethod(params),
      paymentStatus: 'paid',
      paymentRef: params.transactionId || `ref_${params.orderId}`,
      cleaningStatus: 'pending',
    };
    console.log(`[MonitoringService] Transmitting transaction to ${AppConfig.apiBaseUrl}/transactions:`, payload.orderId);
    const ok = await postTransaction(payload, 'transaction recording');
    if (ok) console.log('✅ [MonitoringService] Transaction recorded in monitoring backend');
    return ok;
  } catch (err: any) {
    console.warn('[MonitoringService] Network error sending transaction to monitoring backend:', err.message);
    return false;
  }
}

/**
 * Report an order the customer cancelled after confirming it but before payment completed.
 * The monitoring backend stores it as a cancelled record (no revenue) so owners can see it.
 */
export async function reportKioskOrderCancelled(
  params: Omit<RecordTransactionParams, 'transactionId' | 'channel'>
): Promise<boolean> {
  try {
    const payload = {
      ...buildOrderPayload(params),
      paymentMethod: params.paymentMethod || 'none',
      paymentStatus: 'cancelled',
      paymentRef: null,
      cleaningStatus: 'cancelled',
    };
    console.log(`[MonitoringService] Reporting cancelled order #${params.orderId}`);
    const ok = await postTransaction(payload, 'cancelled order');
    if (ok) console.log(`✅ [MonitoringService] Cancelled order #${params.orderId} reported`);
    return ok;
  } catch (err: any) {
    console.warn('[MonitoringService] Network error reporting cancelled order:', err.message);
    return false;
  }
}

/**
 * Update the cleaning status of an active transaction (e.g. 'in_progress', 'completed').
 */
export async function updateKioskCleaningStatus(
  orderId: string,
  cleaningStatus: 'pending' | 'in_progress' | 'completed' | 'cancelled'
): Promise<boolean> {
  try {
    console.log(`[MonitoringService] Updating cleaningStatus of #${orderId} to '${cleaningStatus}'`);

    const response = await fetch(`${AppConfig.apiBaseUrl}/transactions/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cleaningStatus }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn('[MonitoringService] Backend rejected cleaning update:', errText);
      return false;
    }

    console.log(`✅ [MonitoringService] Order #${orderId} cleaning status updated to '${cleaningStatus}'`);
    return true;
  } catch (err: any) {
    console.warn('[MonitoringService] Network error updating cleaning status:', err.message);
    return false;
  }
}

/**
 * Send ESP32 / Kiosk hardware status and 13-part health telemetry heartbeat.
 * While a lane runs, only that lane's reservoir and actuators lose health; the
 * legacy waterLevelPercent / soapLevelPercent mirror the two reservoirs.
 */
export async function sendKioskHeartbeat(telemetry: TelemetryParams): Promise<boolean> {
  try {
    const changed: PartReading[] = [];
    const lane = telemetry.activeLane;
    if (lane && telemetry.status === 'busy') {
      for (const [key, wear] of Object.entries(LANE_WEAR[lane]) as [HardwarePartKey, number][]) {
        const current = partsHealth[key];
        if (typeof current !== 'number') continue; // wait until the backend reading is known
        const next = Math.max(5, Math.round((current - wear) * 1000) / 1000);
        partsHealth[key] = next;
        changed.push({ key, healthPercent: next });
      }
    }

    const disinfectant = changed.find((p) => p.key === 'disinfectantReservoir')?.healthPercent;
    const deodorizer = changed.find((p) => p.key === 'deodorizerReservoir')?.healthPercent;

    const payload = {
      kioskId: AppConfig.kioskId,
      status: telemetry.status || 'online',
      doorLocked: Boolean(telemetry.doorLocked),
      currentOrderId: telemetry.currentOrderId !== undefined ? telemetry.currentOrderId : null,
      currentActivity: telemetry.currentActivity || 'Idle - Ready for customer',
      ...(changed.length > 0 ? { partsHealth: changed } : {}),
      ...(disinfectant !== undefined
        ? { disinfectantLevelPercent: disinfectant, waterLevelPercent: disinfectant }
        : {}),
      ...(deodorizer !== undefined
        ? { deodorizerLevelPercent: deodorizer, soapLevelPercent: deodorizer }
        : {}),
    };

    const response = await fetch(`${AppConfig.apiBaseUrl}/machine/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      const data = await response.json().catch(() => null);
      // The backend rounds to whole percents; keep our finer value for parts we just changed.
      const confirmed = { ...partsHealth };
      syncPartsFromBackend(data?.kiosk);
      for (const part of changed) partsHealth[part.key] = confirmed[part.key];
    }
    return response.ok;
  } catch {
    // Non-blocking for offline/testing robustness
    return false;
  }
}

/**
 * Register active web origin with the backend launcher auto-discovery hub.
 */
export async function registerShoecleanOrigin(): Promise<void> {
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      await fetch(`${AppConfig.apiBaseUrl}/launcher/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: window.location.origin,
          kioskId: AppConfig.kioskId,
          appName: 'shoeclean',
        }),
      });
    } catch {
      // Non-blocking
    }
  }
}
