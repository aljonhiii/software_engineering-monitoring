/**
 * Order and payment type definitions.
 */

import { CleaningService, ServiceAddon } from './service';

/** Payment methods available in the vendo: coin slot or QR e-wallet (no bill acceptor) */
export type PaymentMethod = 'coins' | 'ewallet';

/** Payment status throughout the flow */
export type PaymentStatus = 'pending' | 'processing' | 'completed' | 'failed';

/** Current order state */
export interface Order {
  id: string;
  services: CleaningService[];
  addons: ServiceAddon[];
  totalPrice: number;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentStatus;
  createdAt: Date;
}

/** Digital payment details for E-Wallet / QR Ph */
export interface DigitalPaymentDetails {
  sourceId: string;
  qrCodeUrl?: string;
  qrPayload?: string;
  checkoutUrl?: string;
  amountCentavos: number;
  status:
    | 'pending'
    | 'chargeable'
    | 'paid'
    | 'expired'
    | 'failed'
    | 'COMPLETED'
    | 'ACTIVE'
    | 'PAID'
    | 'SETTLED';
  expiresAt: string;
  referenceNumber: string;
}

/** Payment result returned by the payment service */
export interface PaymentResult {
  success: boolean;
  transactionId: string;
  message: string;
  timestamp: Date;
  digitalDetails?: DigitalPaymentDetails;
}
