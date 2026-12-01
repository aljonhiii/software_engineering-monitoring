import { KioskMachine } from '../types';

/**
 * The kiosk location flow (location-method → map-select → confirm) runs in two modes:
 * - 'onboarding': first-time setup, walks every assigned kiosk that has no location yet.
 * - 'settings': sets or updates one kiosk's location from Settings after onboarding.
 */
export type LocationFlowMode = 'onboarding' | 'settings';

/** Route params that say which kiosk the flow is setting up. Every screen forwards them. */
export interface KioskLocationTarget {
  kioskId?: string;
  kioskName?: string;
  /** 1-based position of this kiosk in the onboarding run ("Kiosk 1 of 2"). */
  stepIndex?: string;
  totalToSetup?: string;
  mode?: string;
}

const TARGET_KEYS = ['kioskId', 'kioskName', 'stepIndex', 'totalToSetup', 'mode'] as const;

/** Only the non-empty target params, ready to spread into router params. */
export function targetParams(target: KioskLocationTarget): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of TARGET_KEYS) {
    const value = target[key];
    if (value !== undefined && value !== null && String(value) !== '') {
      out[key] = String(value);
    }
  }
  return out;
}

export function isSettingsMode(mode?: string | string[]): boolean {
  return (Array.isArray(mode) ? mode[0] : mode) === 'settings';
}

export function kioskHasLocation(kiosk: Pick<KioskMachine, 'latitude' | 'longitude'>): boolean {
  const { latitude, longitude } = kiosk;
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) {
    return false;
  }
  return Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));
}

/**
 * Kiosks that still need a location, in the backend's assignment order when it is known
 * (the machine status list itself is sorted by name).
 */
export function orderPendingKiosks(kiosks: KioskMachine[], pendingIds?: string[] | null): KioskMachine[] {
  const pending = kiosks.filter((k) => !kioskHasLocation(k));
  if (!pendingIds || pendingIds.length === 0) return pending;
  const rank = (id: string) => {
    const index = pendingIds.indexOf(id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...pending].sort((a, b) => rank(a.id) - rank(b.id));
}

/** Onboarding target for the first kiosk still missing a location, or null when none is left. */
export function nextOnboardingTarget(
  kiosks: KioskMachine[],
  pendingIds?: string[] | null
): KioskLocationTarget | null {
  const pending = orderPendingKiosks(kiosks, pendingIds);
  if (pending.length === 0) return null;
  const total = kiosks.length;
  return {
    kioskId: pending[0].id,
    kioskName: pending[0].name,
    stepIndex: String(total - pending.length + 1),
    totalToSetup: String(total),
    mode: 'onboarding',
  };
}
