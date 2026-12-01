/**
 * Canonical Shoe Care Station hardware model (13 parts), shared by the
 * Customer Kiosk heartbeat, the Owner Monitoring app and the Web Admin.
 *
 * Stored form (`parts_health` column / memoryStore field): { [partKey]: healthPercent }
 * API form (`partsHealth`): array of HardwarePartHealth objects, see formatPartsHealth().
 */

export const HARDWARE_PART_CATEGORIES = {
  consumables: 'Consumables',
  control: 'Control & Power',
  actuators: 'Fluid & Air Actuators',
  io: 'Safety & Payment I/O',
};

export const HARDWARE_PARTS = [
  {
    key: 'disinfectantReservoir',
    name: 'Disinfectant Solution Tank',
    shortCode: 'TKS',
    category: 'consumables',
    metricLabel: 'Tank S solution level',
    image: '/hardware-parts/reservoir-tank.png',
  },
  {
    key: 'deodorizerReservoir',
    name: 'Deodorizer Solution Tank',
    shortCode: 'TKD',
    category: 'consumables',
    metricLabel: 'Tank D solution level',
    image: '/hardware-parts/reservoir-tank.png',
  },
  {
    key: 'esp32',
    name: 'ESP32 Microcontroller',
    shortCode: 'ESP',
    category: 'control',
    metricLabel: 'Firmware, Wi-Fi and I/O self-check',
    image: '/hardware-parts/esp32.png',
  },
  {
    key: 'relayModule',
    name: '4-Ch Relay / MOSFET Driver',
    shortCode: 'RLY',
    category: 'control',
    metricLabel: 'Switching channel response',
    image: '/hardware-parts/relay-module.png',
  },
  {
    key: 'powerSupply',
    name: '12V DC Power Supply',
    shortCode: 'PSU',
    category: 'control',
    metricLabel: 'Output voltage stability',
    image: '/hardware-parts/power-supply.png',
  },
  {
    key: 'disinfectantPump',
    name: 'Disinfectant DC Pump',
    shortCode: 'P-S',
    category: 'actuators',
    metricLabel: 'Pump S flow rate',
    image: '/hardware-parts/dc-pump.png',
  },
  {
    key: 'deodorizerPump',
    name: 'Deodorizer DC Pump',
    shortCode: 'P-D',
    category: 'actuators',
    metricLabel: 'Pump D flow rate',
    image: '/hardware-parts/dc-pump.png',
  },
  {
    key: 'mistNozzles',
    name: 'Fine-Mist Nozzles (×4)',
    shortCode: 'NZL',
    category: 'actuators',
    metricLabel: 'Spray pattern and clog check',
    image: '/hardware-parts/mist-nozzle.png',
  },
  {
    key: 'dcFan',
    name: 'DC Drying Fan',
    shortCode: 'FAN',
    category: 'actuators',
    metricLabel: 'Airflow and bearing condition',
    image: '/hardware-parts/dc-fan.png',
  },
  {
    key: 'heatingElement',
    name: 'PTC Heating Element',
    shortCode: 'HTR',
    category: 'actuators',
    metricLabel: 'Warm-air heating output',
    image: '/hardware-parts/heater-coil.png',
  },
  {
    key: 'doorLock',
    name: 'Electronic Door Latch',
    shortCode: 'LCK',
    category: 'io',
    metricLabel: 'Latch actuation and door sensor',
    image: '/hardware-parts/door-lock.png',
  },
  {
    key: 'coinAcceptor',
    name: 'Coin Acceptor',
    shortCode: 'CIN',
    category: 'io',
    metricLabel: 'Coin validation accuracy',
    image: '/hardware-parts/coin-acceptor.png',
  },
  {
    key: 'qrScanner',
    name: 'QR Code Scanner & Screen',
    shortCode: 'QRS',
    category: 'io',
    metricLabel: 'Scan success and touch response',
    image: '/hardware-parts/qr-scanner.png',
  },
];

export const HARDWARE_PART_KEYS = HARDWARE_PARTS.map((p) => p.key);

export const DEFAULT_SERVICES_OFFERED = 'Brush Cleaning, Sanitizing & Deodorizing, Warm-Air Dryer';

export function clampPercent(value, fallback = 100) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/** optimal >= 80, warning 50-79, critical < 50 */
export function classifyHealth(percent) {
  const pct = clampPercent(percent, 0);
  if (pct >= 80) return 'optimal';
  if (pct >= 50) return 'warning';
  return 'critical';
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Realistic, distinct-per-kiosk baseline health (72-99%), with an occasional
 * warning-level component so live demos have something to look at.
 * Deterministic: the same kiosk always gets the same baseline.
 */
export function buildDefaultPartsHealth(kiosk = {}) {
  const seedBase = String(kiosk.id || kiosk.kiosk_id || 'KIOSK');
  const map = {};
  HARDWARE_PARTS.forEach((part, index) => {
    const h = hashString(`${seedBase}:${part.key}`);
    let pct = 72 + (h % 28); // 72..99
    // Roughly one kiosk in three gets one worn component (58-74%).
    if (hashString(seedBase) % 3 === 0 && index === 3 + (hashString(seedBase) % 9)) {
      pct = 58 + (h % 17);
    }
    map[part.key] = pct;
  });
  map.disinfectantReservoir = clampPercent(kiosk.water_level_pct ?? kiosk.waterLevelPercent, 100);
  map.deodorizerReservoir = clampPercent(kiosk.soap_level_pct ?? kiosk.soapLevelPercent, 100);
  return map;
}

/** Parse a stored parts_health value (JSON string, object map or array) into a { key: pct } map. */
export function parsePartsHealth(raw) {
  if (!raw) return {};
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const map = {};
  if (Array.isArray(value)) {
    value.forEach((item) => {
      const key = item?.key || item?.id;
      const pct = item?.healthPercent ?? item?.health ?? item?.percent;
      if (HARDWARE_PART_KEYS.includes(key) && pct !== undefined && pct !== null) {
        map[key] = clampPercent(pct);
      }
    });
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, pct]) => {
      if (!HARDWARE_PART_KEYS.includes(key)) return;
      const num = typeof pct === 'object' && pct !== null ? pct.healthPercent ?? pct.health : pct;
      if (num !== undefined && num !== null) map[key] = clampPercent(num);
    });
  }
  return map;
}

/** Merge incoming partial telemetry into an existing map. */
export function mergePartsHealth(existing, incoming) {
  return { ...parsePartsHealth(existing), ...parsePartsHealth(incoming) };
}

/**
 * Resolve the complete 13-part map for a kiosk: stored values first, defaults for
 * anything missing, and the two reservoirs always mirror the live tank levels.
 */
export function resolvePartsHealthMap(kiosk = {}, machineStatus = null) {
  const waterLevel = machineStatus?.water_level_pct ?? kiosk.water_level_pct ?? 100;
  const soapLevel = machineStatus?.soap_level_pct ?? kiosk.soap_level_pct ?? 100;
  const stored = parsePartsHealth(machineStatus?.parts_health ?? kiosk.parts_health);
  const defaults = buildDefaultPartsHealth({ ...kiosk, water_level_pct: waterLevel, soap_level_pct: soapLevel });
  return {
    ...defaults,
    ...stored,
    disinfectantReservoir: clampPercent(waterLevel, 100),
    deodorizerReservoir: clampPercent(soapLevel, 100),
  };
}

export function formatPartsHealth(map) {
  return HARDWARE_PARTS.map((part) => {
    const healthPercent = clampPercent(map?.[part.key], 100);
    return {
      key: part.key,
      name: part.name,
      shortCode: part.shortCode,
      category: part.category,
      categoryLabel: HARDWARE_PART_CATEGORIES[part.category],
      metricLabel: part.metricLabel,
      image: part.image,
      healthPercent,
      status: classifyHealth(healthPercent),
    };
  });
}

export function computeOverallHealth(partsHealth) {
  const values = Array.isArray(partsHealth)
    ? partsHealth.map((p) => Number(p.healthPercent))
    : Object.values(parsePartsHealth(partsHealth));
  const valid = values.filter(Number.isFinite);
  if (valid.length === 0) return 100;
  return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
}

/**
 * Health fields every kiosk payload carries (machine status, admin kiosks, socket events).
 */
export function buildKioskHealthFields(kiosk = {}, machineStatus = null) {
  const map = resolvePartsHealthMap(kiosk, machineStatus);
  const partsHealth = formatPartsHealth(map);
  return {
    partsHealth,
    overallHealthPercent: computeOverallHealth(partsHealth),
    disinfectantLevelPercent: map.disinfectantReservoir,
    deodorizerLevelPercent: map.deodorizerReservoir,
    waterLevelPercent: map.disinfectantReservoir,
    soapLevelPercent: map.deodorizerReservoir,
  };
}

/** Replace legacy service lists with the current Brush + Sanitizing & Deodorizing + Dryer menu. */
export function normalizeServicesOffered(value) {
  const text = String(value || '').trim();
  if (!text) return DEFAULT_SERVICES_OFFERED;
  if (/uv|sanitation|disinfection|deodorize\b|bill|Disinfectant,\s*Deodorizer/i.test(text)) {
    return DEFAULT_SERVICES_OFFERED;
  }
  return text;
}
