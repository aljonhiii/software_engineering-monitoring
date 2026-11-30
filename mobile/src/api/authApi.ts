import { apiClient, setToken } from './client';
import { User } from '../types';

export interface LoginResult {
  success: boolean;
  message?: string;
  token: string;
  user: User;
}

export async function loginApi(identifier: string, password: string): Promise<LoginResult> {
  const res = await apiClient<LoginResult>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });

  if (res.success && res.token) {
    await setToken(res.token);
  }

  return res as unknown as LoginResult;
}

export async function getMeApi(): Promise<{ success: boolean; user: User }> {
  const res = await apiClient<{ success: boolean; user: User }>('/auth/me', {
    method: 'GET',
  });
  return res;
}

export async function changePasswordApi(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
  return apiClient('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export interface ForgotPasswordResult {
  success: boolean;
  message: string;
  /** Half-censored email the code was sent to, e.g. maria.******@gmail.com */
  maskedEmail: string;
  deliveryMode: 'smtp' | 'console_dev' | 'smtp_error';
  expiresInMinutes?: number;
  resendAfterSeconds?: number;
}

/** Step 1: email a 6-digit reset code to the owner account (email or username). */
export async function forgotPasswordApi(identifier: string): Promise<ForgotPasswordResult> {
  return apiClient<ForgotPasswordResult>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ identifier }),
  });
}

/** Step 2: check the 6-digit code before asking for a new password. */
export async function verifyResetCodeApi(
  identifier: string,
  code: string
): Promise<{ success: boolean; message: string }> {
  return apiClient('/auth/verify-reset-code', {
    method: 'POST',
    body: JSON.stringify({ identifier, code }),
  });
}

/** Step 3: set the new password (min 6 characters). */
export async function resetPasswordApi(
  identifier: string,
  code: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  return apiClient('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ identifier, code, newPassword }),
  });
}
