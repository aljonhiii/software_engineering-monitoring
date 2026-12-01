export type UserRole = 'superadmin' | 'buyer' | 'owner' | 'admin';

export interface User {
  id: string;
  username: string;
  email: string;
  fullName: string;
  phone?: string | null;
  companyName?: string | null;
  role: UserRole;
  accountStatus?: string;
  assignedKioskIds?: string[] | null;
  onboardingCompleted?: boolean;
  /** Assigned kiosks that still have no location, in assignment order. */
  pendingLocationKioskIds?: string[];
  createdAt?: string;
}

export interface ServiceAddon {
  id?: string;
  name: string;
  price: number;
}

export type PaymentMethodType = 'cash' | 'gcash' | 'maya';
export type PaymentStatusType = 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
export type CleaningStatusType = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';

export interface Transaction {
  id: string;
  orderId: string;
  kioskId: string;
  kioskName?: string;
  kioskLocation?: string;
  shoeType: string;
  serviceTier: string;
  serviceName: string;
  /** Cleaning lanes in the order: Disinfectant and/or Deodorizer */
  services?: { id: string; name: string; price: number }[];
  addons: ServiceAddon[];
  basePrice: number;
  addonsPrice: number;
  totalAmount: number;
  paymentMethod: PaymentMethodType | string;
  paymentStatus: PaymentStatusType;
  paymentRef?: string | null;
  cleaningStatus: CleaningStatusType;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
}

export interface KioskSummary {
  id: string;
  name: string;
  location: string;
  city: string;
  status: 'online' | 'offline' | 'busy' | 'error' | 'maintenance';
  waterLevelPercent: number;
  soapLevelPercent: number;
  disinfectantLevelPercent?: number;
  deodorizerLevelPercent?: number;
  overallHealthPercent?: number;
  doorLocked: boolean;
  currentActivity: string;
}

export interface FleetHealth {
  online: number;
  busy: number;
  maintenance: number;
  offline: number;
  total: number;
}

export interface DashboardStats {
  todayRevenue: number;
  todayTransactionsCount: number;
  todayPaidCount: number;
  allTimeRevenue: number;
  totalTransactionsCount: number;
  successfulPaymentsCount: number;
  pendingPaymentsCount: number;
  failedPaymentsCount: number;
  completedCleansCount: number;
  activeCleansCount: number;
  assignedKiosksCount?: number;
  primaryKioskId?: string | null;
  primaryKioskName?: string;
  machineStatus: 'online' | 'offline' | 'busy' | 'error' | 'maintenance';
  machineActivity: string;
  doorLocked: boolean;
  waterLevelPercent: number;
  soapLevelPercent: number;
  disinfectantLevelPercent?: number;
  deodorizerLevelPercent?: number;
  overallHealthPercent?: number;
  lastHeartbeat?: string | null;
  recentTransactions: {
    id: string;
    orderId: string;
    kioskId?: string;
    kioskName?: string;
    shoeType: string;
    serviceName: string;
    totalAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    cleaningStatus: string;
    createdAt: string;
  }[];
  activities: {
    id: string;
    type: string;
    title: string;
    time: string;
    kioskName?: string;
  }[];
  // Multi-kiosk fleet data
  ownedKiosks?: KioskSummary[];
  fleetHealth?: FleetHealth;
}

/** Hardware part categories of the Shoe Care Station */
export type HardwarePartCategory = 'consumables' | 'control' | 'actuators' | 'io';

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

/** One of the 13 parts reported by the backend */
export interface HardwarePartHealth {
  key: HardwarePartKey | string;
  name: string;
  shortCode: string;
  category: HardwarePartCategory;
  categoryLabel: string;
  metricLabel: string;
  image: string;
  healthPercent: number;
  status: 'optimal' | 'warning' | 'critical';
}

export interface KioskMachine {
  id: string;
  name: string;
  address?: string;
  city?: string;
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  operatingHours?: string;
  status: 'online' | 'offline' | 'busy' | 'error' | 'maintenance';
  doorLocked: boolean;
  waterLevelPercent: number;
  soapLevelPercent: number;
  disinfectantLevelPercent?: number;
  deodorizerLevelPercent?: number;
  partsHealth?: HardwarePartHealth[];
  overallHealthPercent?: number;
  currentOrderId?: string | null;
  currentActivity: string;
  lastHeartbeat?: string | null;
}

export interface KioskLocationRegistrationPayload {
  kioskId?: string;
  latitude: number;
  longitude: number;
  address: string;
  barangay?: string;
  city?: string;
  locationName?: string;
}

export interface PaymentsLedgerSummary {
  totalCollected: number;
  successfulCount: number;
  pendingCount: number;
  failedCount: number;
  methodsSummary: {
    cash: { count: number; amount: number };
    gcash: { count: number; amount: number };
    maya: { count: number; amount: number };
  };
}

export interface SalesReport {
  period: 'day' | 'week' | 'month';
  summary: {
    totalRevenue: number;
    totalOrders: number;
    averageOrderValue: number;
  };
  chart: {
    labels: string[];
    datasets: { data: number[] }[];
    /** Paid orders per chart bucket (newer backends only) */
    orders?: number[];
  };
  breakdowns: {
    byShoeType: Record<string, number>;
    byService: Record<string, number>;
  };
}
