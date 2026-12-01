import { apiClient } from './client';
import { KioskMachine, KioskLocationRegistrationPayload } from '../types';

export async function getMachineStatusApi(): Promise<{ success: boolean; kiosks: KioskMachine[] }> {
  return apiClient('/machine/status', {
    method: 'GET',
  });
}

export async function registerKioskLocationApi(
  payload: KioskLocationRegistrationPayload
): Promise<{
  success: boolean;
  message: string;
  kiosk?: {
    id: string;
    name?: string;
    latitude: number;
    longitude: number;
    address: string;
    barangay?: string;
    city?: string;
    location?: string;
  };
  onboardingCompleted?: boolean;
  pendingLocationKioskIds?: string[];
  remainingCount?: number;
}> {
  const send = () =>
    apiClient('/machine/register-location', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

  try {
    return await send();
  } catch (err: any) {
    // Saving a location is idempotent, so retry once when the request never got
    // an answer (timeout or dropped connection) instead of failing the onboarding.
    const msg = String(err?.message || '').toLowerCase();
    const noResponse =
      msg.includes('timed out') || msg.includes('cancel') || msg.includes('network') || msg.includes('fetch failed');
    if (!noResponse) throw err;
    return send();
  }
}

export async function skipKioskLocationSetupApi(): Promise<{
  success: boolean;
  message: string;
  onboardingCompleted?: boolean;
  pendingLocationKioskIds?: string[];
}> {
  return apiClient('/machine/skip-location', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
