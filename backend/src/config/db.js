import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_SERVICES_OFFERED,
  normalizeServicesOffered,
  resolvePartsHealthMap,
} from './hardwareParts.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

let pool = null;
let isDbConnected = false;
let hasRunAutoMigration = false;

// The 3 approved footwear categories the Shoe Care Station supports out of the box.
export const DEFAULT_SHOE_TYPES = [
  {
    id: 'sports',
    name: 'Sports Footwear',
    description: 'Running shoes, basketball shoes, athletic trainers',
    badge: 'Active Mesh Care',
    material_care_note: 'Soft-brush cleaning and sanitizing mist keep breathable athletic shoes fresh.',
    image_key: 'sports',
    image_url: '/shoes/sports.png',
    is_active: 1,
    sort_order: 1,
  },
  {
    id: 'leather',
    name: 'Leather Footwear',
    description: 'Dress shoes, leather sneakers, school shoes',
    badge: 'Gentle Leather Care',
    material_care_note: 'Gentle soft bristles and low-moisture sanitizing mist clean leather without soaking.',
    image_key: 'leather',
    image_url: '/shoes/leather.png',
    is_active: 1,
    sort_order: 2,
  },
  {
    id: 'non-leather',
    name: 'Non-Leather Footwear',
    description: 'Canvas, mesh, synthetic, suede, and casual shoes',
    badge: 'Everyday Fabric Care',
    material_care_note: 'Balanced soft-brush and sanitizing mist care tailored for fabric and synthetic shoes.',
    image_key: 'canvas',
    image_url: '/shoes/canvas.png',
    is_active: 1,
    sort_order: 3,
  },
];

const SHOE_TYPE_KEYWORDS = [
  ['non-leather', 'Non-Leather Footwear'],
  ['non leather', 'Non-Leather Footwear'],
  ['sport', 'Sports Footwear'],
  ['mesh', 'Sports Footwear'],
  ['leather', 'Leather Footwear'],
  ['canvas', 'Non-Leather Footwear'],
  ['synthetic', 'Non-Leather Footwear'],
];

// Standardized shoe type helper: keeps the 3 approved types and any custom Web Admin type.
export function normalizeShoeType(rawType) {
  if (!rawType) return 'Non-Leather Footwear';
  const val =
    typeof rawType === 'object' ? String(rawType.name || rawType.id || '') : String(rawType);
  const clean = val.trim();
  if (!clean) return 'Non-Leather Footwear';
  const lower = clean.toLowerCase();

  const known = (memoryStore.shoe_types || []).find(
    (s) => String(s.id).toLowerCase() === lower || String(s.name).toLowerCase() === lower
  );
  if (known) return known.name;

  const keyword = SHOE_TYPE_KEYWORDS.find(([key]) => lower.includes(key));
  if (keyword) return keyword[1];

  return clean;
}

export const CLEANING_SERVICE_CATALOG = {
  brush: { id: 'brush', name: 'Brush Cleaning', price: 20 },
  sanitizing: { id: 'sanitizing', name: 'Sanitizing & Deodorizing', price: 20 },
};

/** Which cleaning services a tier/name string mentions (combines disinfectant + deodorizer into sanitizing). */
function detectCleaningIds(...rawValues) {
  const combined = rawValues
    .flat()
    .map((v) => (typeof v === 'object' && v !== null ? `${v.id || ''} ${v.name || ''}` : String(v || '')))
    .join(' ')
    .toLowerCase();
  const ids = [];
  if (combined.includes('brush')) {
    ids.push('brush');
  }
  if (
    combined.includes('sanit') ||
    combined.includes('disinfect') ||
    combined.includes('deodor') ||
    combined.includes('deep')
  ) {
    ids.push('sanitizing');
  }
  return ids;
}

/**
 * Normalize the cleaning services of an order into [{ id, name, price }].
 * Accepts a services array, a joined tier ("brush+sanitizing") or a joined name.
 */
export function normalizeServices(rawServices, rawTier, rawName) {
  let list = rawServices;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list || '[]');
    } catch {
      list = [];
    }
  }
  const fromList = Array.isArray(list) ? detectCleaningIds(list) : [];
  const ids = fromList.length > 0 ? fromList : detectCleaningIds(rawTier, rawName);
  const finalIds = ids.length > 0 ? ids : ['sanitizing'];
  return finalIds.map((id) => {
    const match = Array.isArray(list)
      ? list.find((s) => detectCleaningIds(s).includes(id) && Number.isFinite(Number(s?.price)))
      : null;
    return {
      ...CLEANING_SERVICE_CATALOG[id],
      price: match ? Number(match.price) : CLEANING_SERVICE_CATALOG[id].price,
    };
  });
}

// Standardized service tier helper ('brush' | 'sanitizing' | 'brush+sanitizing')
export function normalizeServiceTier(rawTier, rawName, rawServices) {
  return normalizeServices(rawServices, rawTier, rawName)
    .map((s) => s.id)
    .join('+');
}

// Standardized service name helper ('Brush Cleaning' | 'Sanitizing & Deodorizing' | 'Brush Cleaning + Sanitizing & Deodorizing')
export function normalizeServiceName(rawName, rawTier, rawServices) {
  return normalizeServices(rawServices, rawTier, rawName)
    .map((s) => s.name)
    .join(' + ');
}

// Standardized add-ons helper: the warm-air Dryer is the only add-on the hardware supports.
export function normalizeAddons(rawAddons) {
  let list = [];
  if (typeof rawAddons === 'string') {
    try {
      list = JSON.parse(rawAddons || '[]');
    } catch {
      list = [];
    }
  } else if (Array.isArray(rawAddons)) {
    list = rawAddons;
  }

  const hasDryer = list.some((addon) =>
    String(addon?.name || addon?.id || addon || '').toLowerCase().includes('dryer')
  );
  if (!hasDryer) return [];
  const dryer = list.find((addon) =>
    String(addon?.name || addon?.id || addon || '').toLowerCase().includes('dryer')
  );
  return [{ id: 'dryer', name: 'Dryer', price: Number(dryer?.price || 20) }];
}

// Helper to normalize role names across legacy ('owner') and central platform ('buyer', 'superadmin')
export function normalizeUserRole(role) {
  if (!role) return 'buyer';
  const r = String(role).toLowerCase();
  if (r === 'superadmin') return 'superadmin';
  if (r === 'buyer' || r === 'owner') return 'buyer';
  if (r === 'admin') return 'admin';
  return 'buyer';
}

// Active memory store for development fallback when MySQL is offline
export const memoryStore = {
  users: [
    {
      id: 'USR-000-SUPERADMIN',
      username: 'superadmin',
      email: 'superadmin@kixcleen.com',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'KixCleen Central Super Admin',
      phone: '+63 917 100 0001',
      company_name: 'KixCleen Systems HQ',
      role: 'superadmin',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'USR-001-OWNER',
      username: 'owner',
      email: 'owner@kixcleen.com',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'Aljon Reyes (Metro Kix Buyer)',
      phone: '+63 917 555 0101',
      company_name: 'Metro Kix Ventures Inc.',
      role: 'buyer',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'USR-002-ADMIN',
      username: 'admin',
      email: 'admin@kixcleen.com',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'Floor Operations Admin',
      phone: '+63 917 555 0102',
      company_name: 'KixCleen Operations',
      role: 'admin',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date(Date.now() - 18 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'USR-003-BUYER2',
      username: 'marcosantos',
      email: 'marco.santos@kixpartner.ph',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'Marco Santos',
      phone: '+63 918 888 2200',
      company_name: 'BGC Clean Kicks Corp.',
      role: 'buyer',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'USR-SAMPLE-BUYER',
      username: 'sample',
      email: 'sample@kixcleen.com',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'Sample Kiosk Owner',
      phone: '+63 917 123 4567',
      company_name: 'Sample Kix Ventures',
      role: 'buyer',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
  ],
  kiosks: [
    {
      id: 'KIOSK-01-MAIN',
      name: 'KixCleen Vendo #1 — SM North EDSA',
      address: 'North Avenue cor. EDSA, Brgy. Bagong Pag-asa',
      city: 'Quezon City',
      location: 'Main Building Ground Floor Lobby, Near Entrance B',
      latitude: 14.6565,
      longitude: 121.0305,
      status: 'online',
      is_active: 1,
      is_public: 1,
      operating_hours: '10:00 AM - 10:00 PM Daily',
      services_offered: 'Disinfectant, Deodorizer, Warm-Air Dryer',
      door_locked: 0,
      water_level_pct: 88,
      soap_level_pct: 92,
      current_order_id: null,
      current_activity: 'Idle - Awaiting User',
      last_heartbeat: new Date().toISOString(),
      created_at: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'KIOSK-02-BGC',
      name: 'KixCleen Vendo #2 — Bonifacio High Street',
      address: '5th Avenue cor. 28th Street, Bonifacio Global City',
      city: 'Taguig City',
      location: 'B3 Active Zone Walkway, Ground Level',
      latitude: 14.5505,
      longitude: 121.0514,
      status: 'online',
      is_active: 1,
      is_public: 1,
      operating_hours: '24/7 Open Access',
      services_offered: 'Disinfectant, Deodorizer, Warm-Air Dryer',
      door_locked: 0,
      water_level_pct: 94,
      soap_level_pct: 89,
      current_order_id: null,
      current_activity: 'Idle - Ready for customer',
      last_heartbeat: new Date().toISOString(),
      created_at: new Date(Date.now() - 12 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'KIOSK-03-MAKATI',
      name: 'KixCleen Vendo #3 — Glorietta 4 Hub',
      address: 'Ayala Center, Courtyard Drive',
      city: 'Makati City',
      location: 'Second Floor Fitness & Lifestyle Wing',
      latitude: 14.5509,
      longitude: 121.0244,
      status: 'busy',
      is_active: 1,
      is_public: 1,
      operating_hours: '9:00 AM - 9:00 PM Daily',
      services_offered: 'Disinfectant, Deodorizer, Warm-Air Dryer',
      door_locked: 1,
      water_level_pct: 76,
      soap_level_pct: 81,
      current_order_id: 'KIX-20261112-1004',
      current_activity: 'In Progress - Disinfectant Mist Cycle',
      last_heartbeat: new Date().toISOString(),
      created_at: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'KIOSK-04-MANILA',
      name: 'KixCleen Vendo #4 — España University Belt',
      address: 'España Blvd cor. P. Noval St., Sampaloc',
      city: 'Manila',
      location: 'Student Commons Arcade, Ground Floor',
      latitude: 14.6091,
      longitude: 120.9894,
      status: 'online',
      is_active: 1,
      is_public: 1,
      operating_hours: '7:00 AM - 11:00 PM Daily',
      services_offered: 'Disinfectant, Deodorizer, Warm-Air Dryer',
      door_locked: 0,
      water_level_pct: 91,
      soap_level_pct: 95,
      current_order_id: null,
      current_activity: 'Idle - Ready for customer',
      last_heartbeat: new Date().toISOString(),
      created_at: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'KIOSK-05-PASIG',
      name: 'KixCleen Vendo #5 — Ortigas Technopoint',
      address: 'Julia Vargas Ave, Ortigas Center',
      city: 'Pasig City',
      location: 'Tower 1 Basement Parking Elevator Lobby',
      latitude: null,
      longitude: null,
      status: 'maintenance',
      is_active: 1,
      is_public: 1,
      operating_hours: '8:00 AM - 8:00 PM Mon-Sat',
      services_offered: 'Disinfectant, Deodorizer, Warm-Air Dryer',
      door_locked: 0,
      water_level_pct: 45,
      soap_level_pct: 60,
      current_order_id: null,
      current_activity: 'Scheduled Sensor Calibration',
      last_heartbeat: new Date().toISOString(),
      created_at: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
  ],
  kiosk_owners: [
    {
      id: 1,
      kiosk_id: 'KIOSK-01-MAIN',
      buyer_id: 'USR-SAMPLE-BUYER',
      assigned_by: 'USR-000-SUPERADMIN',
      notes: 'Primary flagship kiosk unit assigned to Sample Owner',
      assigned_at: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString(),
    },
    {
      id: 2,
      kiosk_id: 'KIOSK-01-MAIN',
      buyer_id: 'USR-001-OWNER',
      assigned_by: 'USR-000-SUPERADMIN',
      notes: 'Primary flagship kiosk unit',
      assigned_at: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString(),
    },
    {
      id: 3,
      kiosk_id: 'KIOSK-02-BGC',
      buyer_id: 'USR-001-OWNER',
      assigned_by: 'USR-000-SUPERADMIN',
      notes: 'Second expansion unit for Metro Kix Ventures',
      assigned_at: new Date(Date.now() - 12 * 24 * 3600 * 1000).toISOString(),
    },
    {
      id: 4,
      kiosk_id: 'KIOSK-03-MAKATI',
      buyer_id: 'USR-003-BUYER2',
      assigned_by: 'USR-000-SUPERADMIN',
      notes: 'Makati franchise partner unit',
      assigned_at: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
    },
  ],
  machine_status: [
    {
      kiosk_id: 'KIOSK-01-MAIN',
      status: 'online',
      door_locked: 0,
      water_level_pct: 88,
      soap_level_pct: 92,
      current_order_id: null,
      current_activity: 'Idle - Awaiting User',
      error_code: null,
      last_heartbeat: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      kiosk_id: 'KIOSK-02-BGC',
      status: 'online',
      door_locked: 0,
      water_level_pct: 94,
      soap_level_pct: 89,
      current_order_id: null,
      current_activity: 'Idle - Ready for customer',
      error_code: null,
      last_heartbeat: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      kiosk_id: 'KIOSK-03-MAKATI',
      status: 'busy',
      door_locked: 1,
      water_level_pct: 76,
      soap_level_pct: 81,
      current_order_id: 'KIX-20261112-1004',
      current_activity: 'In Progress - Disinfectant Mist Cycle',
      error_code: null,
      last_heartbeat: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      kiosk_id: 'KIOSK-04-MANILA',
      status: 'online',
      door_locked: 0,
      water_level_pct: 91,
      soap_level_pct: 95,
      current_order_id: null,
      current_activity: 'Idle - Ready for customer',
      error_code: null,
      last_heartbeat: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      kiosk_id: 'KIOSK-05-PASIG',
      status: 'maintenance',
      door_locked: 0,
      water_level_pct: 45,
      soap_level_pct: 60,
      current_order_id: null,
      current_activity: 'Scheduled Sensor Calibration',
      error_code: null,
      last_heartbeat: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ],
  transactions: [
    {
      id: 'TX-1001',
      order_id: 'KIX-20261109-1001',
      kiosk_id: 'KIOSK-01-MAIN',
      shoe_type: 'Mesh Shoes',
      service_tier: 'disinfectant+deodorizer',
      service_name: 'Disinfectant + Deodorizer',
      services: JSON.stringify([
        { id: 'disinfectant', name: 'Disinfectant', price: 20 },
        { id: 'deodorizer', name: 'Deodorizer', price: 20 },
      ]),
      addons: JSON.stringify([{ id: 'dryer', name: 'Dryer', price: 20 }]),
      base_price: 40.0,
      addons_price: 20.0,
      total_amount: 60.0,
      payment_method: 'gcash',
      payment_status: 'paid',
      payment_ref: 'xnd_inv_89324',
      cleaning_status: 'completed',
      started_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
      completed_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
      created_at: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
    },
    {
      id: 'TX-1002',
      order_id: 'KIX-20261109-1002',
      kiosk_id: 'KIOSK-01-MAIN',
      shoe_type: 'Canvas Shoes',
      service_tier: 'disinfectant',
      service_name: 'Disinfectant',
      services: JSON.stringify([{ id: 'disinfectant', name: 'Disinfectant', price: 20 }]),
      addons: JSON.stringify([{ id: 'dryer', name: 'Dryer', price: 20 }]),
      base_price: 20.0,
      addons_price: 20.0,
      total_amount: 40.0,
      payment_method: 'cash',
      payment_status: 'paid',
      payment_ref: 'cash_coin_0918',
      cleaning_status: 'completed',
      started_at: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      completed_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
      created_at: new Date(Date.now() - 28 * 60 * 1000).toISOString(),
    },
    {
      id: 'TX-1003',
      order_id: 'KIX-20261109-1003',
      kiosk_id: 'KIOSK-02-BGC',
      shoe_type: 'Leather Shoes',
      service_tier: 'deodorizer',
      service_name: 'Deodorizer',
      services: JSON.stringify([{ id: 'deodorizer', name: 'Deodorizer', price: 20 }]),
      addons: JSON.stringify([]),
      base_price: 20.0,
      addons_price: 0.0,
      total_amount: 20.0,
      payment_method: 'maya',
      payment_status: 'paid',
      payment_ref: 'xnd_inv_99411',
      cleaning_status: 'completed',
      started_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      completed_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
      created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    },
    {
      id: 'TX-1004',
      order_id: 'KIX-20261112-1004',
      kiosk_id: 'KIOSK-03-MAKATI',
      shoe_type: 'Synthetic Shoes',
      service_tier: 'disinfectant',
      service_name: 'Disinfectant',
      services: JSON.stringify([{ id: 'disinfectant', name: 'Disinfectant', price: 20 }]),
      addons: JSON.stringify([{ id: 'dryer', name: 'Dryer', price: 20 }]),
      base_price: 20.0,
      addons_price: 20.0,
      total_amount: 40.0,
      payment_method: 'gcash',
      payment_status: 'paid',
      payment_ref: 'xnd_inv_77210',
      cleaning_status: 'in_progress',
      started_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      completed_at: null,
      created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    },
  ],
  tokens: [],
  shoe_types: DEFAULT_SHOE_TYPES.map((s) => ({
    ...s,
    created_at: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  })),
  inquiries: [],
};

function isLegacyDefaultShoeTypes(list) {
  if (!Array.isArray(list) || list.length !== 4) return false;
  const ids = list.map((s) => String(s.id || '').toLowerCase()).sort().join(',');
  return ids === 'canvas,leather,mesh,synthetic';
}

/**
 * Bring a loaded store up to the current hardware model: seed/upgrade shoe types, give every
 * kiosk a 13-part health map, and normalize service descriptions.
 */
function upgradeMemoryStoreShape() {
  if (
    !Array.isArray(memoryStore.shoe_types) ||
    memoryStore.shoe_types.length === 0 ||
    isLegacyDefaultShoeTypes(memoryStore.shoe_types)
  ) {
    const nowIso = new Date().toISOString();
    memoryStore.shoe_types = DEFAULT_SHOE_TYPES.map((s) => ({ ...s, created_at: nowIso, updated_at: nowIso }));
  }
  if (!Array.isArray(memoryStore.inquiries)) memoryStore.inquiries = [];

  for (const k of memoryStore.kiosks) {
    k.services_offered = normalizeServicesOffered(k.services_offered);
    if (typeof k.current_activity === 'string' && /uv/i.test(k.current_activity)) {
      k.current_activity = 'In Progress - Disinfectant Mist Cycle';
    }
    const ms = memoryStore.machine_status.find((m) => m.kiosk_id === k.id);
    const map = resolvePartsHealthMap(k, ms);
    k.parts_health = map;
    if (ms) {
      ms.parts_health = map;
      if (typeof ms.current_activity === 'string' && /uv/i.test(ms.current_activity)) {
        ms.current_activity = k.current_activity;
      }
    }
  }
}

async function ensureMySqlSchemaUpgraded(dbPool) {
  if (hasRunAutoMigration) return;
  hasRunAutoMigration = true;

  const dbName = process.env.DB_NAME || 'kixcleen_db';
  try {
    const safeAddCol = async (table, col, def) => {
      const [rows] = await dbPool.query(
        'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [dbName, table, col]
      );
      if (rows.length === 0) {
        await dbPool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`);
      }
    };

    await dbPool.query(
      `ALTER TABLE users MODIFY COLUMN role ENUM('superadmin', 'buyer', 'owner', 'admin') NOT NULL DEFAULT 'buyer'`
    );
    await dbPool.query(`ALTER TABLE users MODIFY COLUMN password_hash VARCHAR(255) NULL`);
    await dbPool.query(
      `ALTER TABLE transactions MODIFY COLUMN payment_status ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled') DEFAULT 'pending'`
    );
    await safeAddCol('users', 'first_name', 'VARCHAR(60) NULL AFTER full_name');
    await safeAddCol('users', 'middle_name', 'VARCHAR(60) NULL AFTER first_name');
    await safeAddCol('users', 'last_name', 'VARCHAR(60) NULL AFTER middle_name');
    await safeAddCol('users', 'phone', 'VARCHAR(30) NULL AFTER full_name');
    await safeAddCol('users', 'company_name', 'VARCHAR(120) NULL AFTER phone');
    await safeAddCol(
      'users',
      'account_status',
      "ENUM('invited', 'active', 'deactivated') NOT NULL DEFAULT 'active' AFTER is_active"
    );
    await safeAddCol('users', 'invite_token_hash', 'VARCHAR(255) NULL AFTER account_status');
    await safeAddCol('users', 'invite_expires_at', 'TIMESTAMP NULL AFTER invite_token_hash');

    await safeAddCol('kiosks', 'address', "VARCHAR(255) NOT NULL DEFAULT '' AFTER name");
    await safeAddCol('kiosks', 'city', "VARCHAR(100) NOT NULL DEFAULT '' AFTER address");
    await safeAddCol('kiosks', 'latitude', 'DECIMAL(10, 7) NULL AFTER location');
    await safeAddCol('kiosks', 'longitude', 'DECIMAL(10, 7) NULL AFTER latitude');
    await safeAddCol('kiosks', 'is_active', 'BOOLEAN DEFAULT TRUE AFTER status');
    await safeAddCol('kiosks', 'is_public', 'BOOLEAN DEFAULT TRUE AFTER is_active');
    await safeAddCol(
      'kiosks',
      'operating_hours',
      "VARCHAR(120) DEFAULT '8:00 AM - 10:00 PM Daily' AFTER is_public"
    );
    await safeAddCol(
      'kiosks',
      'services_offered',
      `VARCHAR(255) DEFAULT '${DEFAULT_SERVICES_OFFERED}' AFTER operating_hours`
    );
    await dbPool.query(
      `ALTER TABLE kiosks MODIFY COLUMN services_offered VARCHAR(255) DEFAULT '${DEFAULT_SERVICES_OFFERED}'`
    );
    await dbPool.query(
      `UPDATE kiosks SET services_offered = ?
       WHERE services_offered IS NULL OR services_offered = '' OR services_offered LIKE '%UV%' OR services_offered LIKE '%Sanitation%'`,
      [DEFAULT_SERVICES_OFFERED]
    );
    await safeAddCol('kiosks', 'parts_health', 'JSON NULL AFTER soap_level_pct');

    // Forgot password codes + onboarding flag (the onboarding column was missing on MySQL)
    await safeAddCol('users', 'reset_code_hash', 'VARCHAR(255) NULL AFTER invite_expires_at');
    await safeAddCol('users', 'reset_code_expires_at', 'TIMESTAMP NULL AFTER reset_code_hash');
    await safeAddCol('users', 'onboarding_completed', 'BOOLEAN DEFAULT FALSE AFTER reset_code_expires_at');

    // Cancelled kiosk orders + multi-service orders
    await dbPool.query(
      `ALTER TABLE transactions MODIFY COLUMN payment_status ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled') DEFAULT 'pending'`
    );
    await safeAddCol('transactions', 'services', 'JSON NULL AFTER service_name');

    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS shoe_types (
        id VARCHAR(60) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description VARCHAR(255) NULL,
        badge VARCHAR(60) NULL,
        material_care_note VARCHAR(255) NULL,
        image_key VARCHAR(60) NULL,
        image_url MEDIUMTEXT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        sort_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_shoe_types_active_sort (is_active, sort_order)
      )
    `);
    const [existingShoeRows] = await dbPool.query('SELECT id FROM shoe_types');
    const shouldSeedShoeTypes =
      existingShoeRows.length === 0 || isLegacyDefaultShoeTypes(existingShoeRows);
    if (shouldSeedShoeTypes) {
      if (existingShoeRows.length > 0) {
        await dbPool.query('DELETE FROM shoe_types WHERE id IN (?, ?, ?, ?)', [
          'leather',
          'canvas',
          'mesh',
          'synthetic',
        ]);
      }
      for (const s of DEFAULT_SHOE_TYPES) {
        await dbPool.query(
          `INSERT INTO shoe_types (id, name, description, badge, material_care_note, image_key, image_url, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [s.id, s.name, s.description, s.badge, s.material_care_note, s.image_key, s.image_url, s.is_active, s.sort_order]
        );
      }
    }
    await safeAddCol(
      'kiosks',
      'updated_at',
      'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'
    );

    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS kiosk_owners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kiosk_id VARCHAR(50) NOT NULL,
        buyer_id VARCHAR(50) NOT NULL,
        assigned_by VARCHAR(50) NULL,
        notes VARCHAR(255) NULL,
        assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_kiosk_single_owner (kiosk_id),
        INDEX idx_kiosk_owners_buyer (buyer_id),
        FOREIGN KEY (kiosk_id) REFERENCES kiosks(id) ON DELETE CASCADE,
        FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS machine_status (
        kiosk_id VARCHAR(50) PRIMARY KEY,
        status ENUM('online', 'offline', 'busy', 'error', 'maintenance') NOT NULL DEFAULT 'offline',
        door_locked BOOLEAN DEFAULT FALSE,
        water_level_pct INT DEFAULT 100,
        soap_level_pct INT DEFAULT 100,
        current_order_id VARCHAR(50) NULL,
        current_activity VARCHAR(100) DEFAULT 'Idle',
        error_code VARCHAR(50) NULL,
        last_heartbeat TIMESTAMP NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_machine_status_heartbeat (last_heartbeat),
        FOREIGN KEY (kiosk_id) REFERENCES kiosks(id) ON DELETE CASCADE
      )
    `);
    await safeAddCol('machine_status', 'parts_health', 'JSON NULL AFTER soap_level_pct');
  } catch (err) {
    console.warn('[DB Migration] Auto-upgrade check warning:', err.message);
  }
}

export async function getDbConnection() {
  if (isDbConnected && pool) return pool;

  try {
    const testConn = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'kixcleen_db',
      connectTimeout: 1500,
    });
    await testConn.end();

    pool = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'kixcleen_db',
      waitForConnections: true,
      connectionLimit: 10,
    });
    isDbConnected = true;
    await ensureMySqlSchemaUpgraded(pool);
    console.log('✅ Connected to MySQL / MariaDB database.');
    return pool;
  } catch {
    isDbConnected = false;
    return null;
  }
}

export function isConnectedToMariaDb() {
  return isDbConnected;
}

export function saveMemoryStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(memoryStore, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[DB] Failed to persist memoryStore to disk:', err.message);
  }
}

function ensureSampleBuyerInitialized() {
  const sampleUser = memoryStore.users.find(
    (u) => u.username?.toLowerCase() === 'sample' || u.id === 'USR-SAMPLE-BUYER'
  );
  if (!sampleUser) {
    memoryStore.users.push({
      id: 'USR-SAMPLE-BUYER',
      username: 'sample',
      email: 'sample@kixcleen.com',
      password_hash: '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC', // admin1234
      full_name: 'Sample Kiosk Owner',
      phone: '+63 917 123 4567',
      company_name: 'Sample Kix Ventures',
      role: 'buyer',
      is_active: 1,
      account_status: 'active',
      invite_token_hash: null,
      invite_expires_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  } else {
    sampleUser.account_status = 'active';
    sampleUser.is_active = 1;
    if (!sampleUser.password_hash) {
      sampleUser.password_hash = '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC';
    }
  }

  const sampleAssignment = memoryStore.kiosk_owners.find(
    (ko) => ko.kiosk_id === 'KIOSK-01-MAIN' && (ko.buyer_id === 'USR-SAMPLE-BUYER' || ko.buyer_id === sampleUser?.id)
  );
  if (!sampleAssignment) {
    memoryStore.kiosk_owners.unshift({
      id: Date.now(),
      kiosk_id: 'KIOSK-01-MAIN',
      buyer_id: sampleUser?.id || 'USR-SAMPLE-BUYER',
      assigned_by: 'USR-000-SUPERADMIN',
      notes: 'Primary flagship kiosk unit assigned to Sample Owner',
      assigned_at: new Date().toISOString(),
    });
  }
}

export function loadMemoryStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        if (Array.isArray(data.users)) memoryStore.users = data.users;
        if (Array.isArray(data.kiosks)) memoryStore.kiosks = data.kiosks;
        if (Array.isArray(data.kiosk_owners)) memoryStore.kiosk_owners = data.kiosk_owners;
        if (Array.isArray(data.machine_status)) memoryStore.machine_status = data.machine_status;
        if (Array.isArray(data.transactions)) memoryStore.transactions = data.transactions;
        if (Array.isArray(data.tokens)) memoryStore.tokens = data.tokens;
        if (Array.isArray(data.shoe_types)) memoryStore.shoe_types = data.shoe_types;
        if (Array.isArray(data.inquiries)) memoryStore.inquiries = data.inquiries;
      }
    }
    upgradeMemoryStoreShape();
    ensureSampleBuyerInitialized();
    saveMemoryStore();
  } catch (err) {
    console.warn('[DB] Error loading persisted store, falling back to seed:', err.message);
  }
}

// Automatically load persisted store on module load
loadMemoryStore();

/**
 * Resolve all kiosk IDs assigned to a given buyer.
 * Returns null if the user is a superadmin or admin (meaning unrestricted access to all kiosks),
 * or an array of assigned kiosk ID strings for a buyer/owner.
 */
export async function getAuthorizedKioskIdsForUser(user) {
  if (!user) return [];
  const normRole = normalizeUserRole(user.role);
  if (normRole === 'superadmin' || normRole === 'admin') {
    return null; // Unrestricted
  }

  const isSampleUser = user.username?.toLowerCase() === 'sample' || user.id === 'USR-SAMPLE-BUYER';

  const db = await getDbConnection();
  if (db) {
    const [rows] = await db.query(
      'SELECT kiosk_id FROM kiosk_owners WHERE buyer_id = ? ORDER BY assigned_at ASC',
      [user.id]
    );
    const assigned = rows.map((r) => r.kiosk_id);
    if (assigned.length === 0 && isSampleUser) {
      return ['KIOSK-01-MAIN'];
    }
    return assigned;
  } else {
    const assigned = memoryStore.kiosk_owners
      .filter((ko) => ko.buyer_id === user.id)
      .map((ko) => ko.kiosk_id);
    if (assigned.length === 0 && isSampleUser) {
      return ['KIOSK-01-MAIN'];
    }
    return assigned;
  }
}

/**
 * Helper to check if latitude & longitude are valid real-world numbers.
 */
export function hasValidCoordinates(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined || lat === '' || lng === '') {
    return false;
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  return (
    Number.isFinite(numLat) &&
    Number.isFinite(numLng) &&
    numLat >= -90 &&
    numLat <= 90 &&
    numLng >= -180 &&
    numLng <= 180
  );
}

/**
 * Ordered list of an owner's assigned kiosk IDs that still have no valid location
 * coordinates. Superadmin/admin accounts never have pending kiosks.
 */
export async function getPendingLocationKioskIds(user, assignedKioskIds) {
  if (!user) return [];
  const normRole = normalizeUserRole(user.role);
  if (normRole === 'superadmin' || normRole === 'admin') {
    return [];
  }
  const kioskIds = assignedKioskIds !== undefined ? assignedKioskIds : await getAuthorizedKioskIdsForUser(user);
  if (!kioskIds || kioskIds.length === 0) {
    return [];
  }
  const db = await getDbConnection();
  let kiosks;
  if (db) {
    const [rows] = await db.query('SELECT id, latitude, longitude FROM kiosks WHERE id IN (?)', [kioskIds]);
    kiosks = rows;
  } else {
    kiosks = memoryStore.kiosks.filter((k) => kioskIds.includes(k.id));
  }
  // Keep the assignment order so the onboarding flow walks Kiosk 1, Kiosk 2, ...
  return kioskIds.filter((id) => {
    const k = kiosks.find((row) => row.id === id);
    return !k || !hasValidCoordinates(k.latitude, k.longitude);
  });
}

/**
 * Check whether an owner user has completed the kiosk onboarding setup.
 * Returns true for superadmin/admin, or if the user already finished onboarding
 * (so kiosks assigned later are set up from Settings instead), or once every
 * assigned kiosk has registered coordinates.
 */
export async function checkUserOnboardingStatus(user, assignedKioskIds) {
  if (!user) return true;
  const normRole = normalizeUserRole(user.role);
  if (normRole === 'superadmin' || normRole === 'admin') {
    return true;
  }
  if (user.onboarding_completed === 1 || user.onboarding_completed === true) {
    return true;
  }
  const kioskIds = assignedKioskIds !== undefined ? assignedKioskIds : await getAuthorizedKioskIdsForUser(user);
  if (!kioskIds || kioskIds.length === 0) {
    return false;
  }
  const pending = await getPendingLocationKioskIds(user, kioskIds);
  return pending.length === 0;
}
