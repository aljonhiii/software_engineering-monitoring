import {
  getDbConnection,
  memoryStore,
  saveMemoryStore,
  getAuthorizedKioskIdsForUser,
  getPendingLocationKioskIds,
  hasValidCoordinates,
} from '../config/db.js';
import {
  DEFAULT_SERVICES_OFFERED,
  HARDWARE_PARTS,
  buildKioskHealthFields,
  clampPercent,
  parsePartsHealth,
  resolvePartsHealthMap,
} from '../config/hardwareParts.js';
import { broadcastMachineStatus, broadcastAlert } from '../services/socket.js';
import { sendPushNotification } from '../services/notificationService.js';

const LOW_TANK_PERCENT = 15;
const CRITICAL_PART_PERCENT = 50;

export async function getKioskOwnerIds(kioskId) {
  const db = await getDbConnection();
  if (db) {
    const [ownerRows] = await db.query('SELECT buyer_id FROM kiosk_owners WHERE kiosk_id = ?', [kioskId]);
    return ownerRows.map((r) => r.buyer_id);
  }
  return memoryStore.kiosk_owners.filter((ko) => ko.kiosk_id === kioskId).map((ko) => ko.buyer_id);
}

async function loadKioskRecords(kioskId) {
  const db = await getDbConnection();
  if (db) {
    const [kRows] = await db.query('SELECT * FROM kiosks WHERE id = ? LIMIT 1', [kioskId]);
    const [msRows] = await db.query('SELECT * FROM machine_status WHERE kiosk_id = ? LIMIT 1', [kioskId]);
    return { db, kiosk: kRows[0] || null, ms: msRows[0] || null };
  }
  return {
    db: null,
    kiosk: memoryStore.kiosks.find((k) => k.id === kioskId) || null,
    ms: memoryStore.machine_status.find((m) => m.kiosk_id === kioskId) || null,
  };
}

/**
 * Persist a full machine-status update (tank levels + 13-part health) to MySQL or the JSON store.
 */
export async function persistMachineState(kioskId, state) {
  const {
    status,
    doorLocked,
    waterLevelPercent,
    soapLevelPercent,
    currentOrderId,
    currentActivity,
    errorCode,
    partsMap,
    touchHeartbeat = true,
  } = state;
  const db = await getDbConnection();
  const partsJson = JSON.stringify(partsMap);

  if (db) {
    await db.query(
      `UPDATE kiosks
       SET status = ?, door_locked = ?, water_level_pct = ?, soap_level_pct = ?, parts_health = ?, current_order_id = ?, current_activity = ?${touchHeartbeat ? ', last_heartbeat = NOW()' : ''}
       WHERE id = ?`,
      [status, doorLocked, waterLevelPercent, soapLevelPercent, partsJson, currentOrderId, currentActivity, kioskId]
    );
    await db.query(
      `INSERT INTO machine_status (kiosk_id, status, door_locked, water_level_pct, soap_level_pct, parts_health, current_order_id, current_activity, error_code, last_heartbeat)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         status = VALUES(status),
         door_locked = VALUES(door_locked),
         water_level_pct = VALUES(water_level_pct),
         soap_level_pct = VALUES(soap_level_pct),
         parts_health = VALUES(parts_health),
         current_order_id = VALUES(current_order_id),
         current_activity = VALUES(current_activity),
         error_code = VALUES(error_code)${touchHeartbeat ? ',\n         last_heartbeat = NOW()' : ''}`,
      [kioskId, status, doorLocked, waterLevelPercent, soapLevelPercent, partsJson, currentOrderId, currentActivity, errorCode]
    );
    return;
  }

  const nowIso = new Date().toISOString();
  const k = memoryStore.kiosks.find((item) => item.id === kioskId);
  if (k) {
    k.status = status;
    k.door_locked = doorLocked ? 1 : 0;
    k.water_level_pct = waterLevelPercent;
    k.soap_level_pct = soapLevelPercent;
    k.parts_health = partsMap;
    k.current_order_id = currentOrderId;
    k.current_activity = currentActivity;
    if (touchHeartbeat) k.last_heartbeat = nowIso;
    k.updated_at = nowIso;
  }

  const ms = memoryStore.machine_status.find((m) => m.kiosk_id === kioskId);
  if (ms) {
    ms.status = status;
    ms.door_locked = doorLocked ? 1 : 0;
    ms.water_level_pct = waterLevelPercent;
    ms.soap_level_pct = soapLevelPercent;
    ms.parts_health = partsMap;
    ms.current_order_id = currentOrderId;
    ms.current_activity = currentActivity;
    ms.error_code = errorCode;
    if (touchHeartbeat) ms.last_heartbeat = nowIso;
    ms.updated_at = nowIso;
  } else if (k) {
    memoryStore.machine_status.push({
      kiosk_id: kioskId,
      status,
      door_locked: doorLocked ? 1 : 0,
      water_level_pct: waterLevelPercent,
      soap_level_pct: soapLevelPercent,
      parts_health: partsMap,
      current_order_id: currentOrderId,
      current_activity: currentActivity,
      error_code: errorCode,
      last_heartbeat: nowIso,
      updated_at: nowIso,
    });
  }
  saveMemoryStore();
}

/**
 * Push + socket alerts for tanks that just dropped to the refill threshold and parts that just
 * became critical. Only fires on the transition so a steady low reading does not spam owners.
 */
export function emitHealthAlerts(kioskId, previousMap, nextMap, ownerIds) {
  const tanks = [
    ['disinfectantReservoir', 'Disinfectant Solution Tank (Tank S)'],
    ['deodorizerReservoir', 'Deodorizer Solution Tank (Tank D)'],
  ];
  for (const [key, label] of tanks) {
    const before = previousMap?.[key];
    const after = nextMap[key];
    if (after <= LOW_TANK_PERCENT && (before === undefined || before > LOW_TANK_PERCENT)) {
      const message = `${label} on ${kioskId} is at ${after}%. Refill soon.`;
      broadcastAlert({ type: 'warning', kioskId, partKey: key, message, time: new Date().toISOString() }, ownerIds);
      sendPushNotification(`⚠️ Low ${label.split(' (')[0]}`, message, { kioskId, partKey: key, percent: after });
    }
  }

  for (const part of HARDWARE_PARTS) {
    if (part.category === 'consumables') continue;
    const before = previousMap?.[part.key];
    const after = nextMap[part.key];
    if (after < CRITICAL_PART_PERCENT && (before === undefined || before >= CRITICAL_PART_PERCENT)) {
      const message = `${part.name} on ${kioskId} health dropped to ${after}%. Inspect or replace it.`;
      broadcastAlert({ type: 'error', kioskId, partKey: part.key, message, time: new Date().toISOString() }, ownerIds);
      sendPushNotification('🚨 Critical Hardware Part', message, { kioskId, partKey: part.key, percent: after });
    }
  }
}

export function buildMachinePayload(kioskId, state) {
  const healthFields = buildKioskHealthFields(
    { id: kioskId, water_level_pct: state.waterLevelPercent, soap_level_pct: state.soapLevelPercent },
    { water_level_pct: state.waterLevelPercent, soap_level_pct: state.soapLevelPercent, parts_health: state.partsMap }
  );
  return {
    id: kioskId,
    status: state.status,
    doorLocked: Boolean(state.doorLocked),
    currentOrderId: state.currentOrderId,
    currentActivity: state.currentActivity,
    lastHeartbeat: new Date().toISOString(),
    ...healthFields,
  };
}

export async function getMachineStatus(req, res) {
  try {
    const { kioskId } = req.query;
    const authorizedKioskIds = await getAuthorizedKioskIdsForUser(req.user);

    // If buyer requests a specific kioskId not assigned to them, reject with 403
    if (
      kioskId &&
      authorizedKioskIds !== null &&
      !authorizedKioskIds.includes(String(kioskId))
    ) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied. You are not authorized to access this kiosk.',
      });
    }

    const db = await getDbConnection();
    let kiosks = [];
    let machineStatuses = [];

    if (db) {
      const [rows] = await db.query('SELECT * FROM kiosks ORDER BY name ASC');
      kiosks = rows;
      const [msRows] = await db.query('SELECT * FROM machine_status');
      machineStatuses = msRows;
    } else {
      kiosks = memoryStore.kiosks;
      machineStatuses = memoryStore.machine_status;
    }

    // Scope to buyer's assigned kiosks
    if (authorizedKioskIds !== null) {
      kiosks = kiosks.filter((k) => authorizedKioskIds.includes(k.id));
    }
    if (kioskId) {
      kiosks = kiosks.filter((k) => k.id === String(kioskId));
    }

    const now = Date.now();
    const thresholdMs = (Number(process.env.HEARTBEAT_TIMEOUT_SECONDS) || 3600) * 1000;

    const formatted = kiosks.map((k) => {
      const ms = machineStatuses.find((m) => m.kiosk_id === k.id);
      const hb = ms?.last_heartbeat || k.last_heartbeat;
      const lastHbTime = hb ? new Date(hb).getTime() : 0;
      const isAlive = lastHbTime > 0 && now - lastHbTime <= thresholdMs;
      const rawStatus = ms?.status || k.status || 'online';
      const status =
        rawStatus === 'maintenance' || rawStatus === 'error'
          ? rawStatus
          : isAlive
          ? rawStatus === 'offline'
            ? 'online'
            : rawStatus
          : rawStatus;

      return {
        id: k.id,
        name: k.name,
        address: k.address || '',
        city: k.city || '',
        location: k.location,
        latitude: k.latitude !== null && k.latitude !== undefined ? Number(k.latitude) : null,
        longitude: k.longitude !== null && k.longitude !== undefined ? Number(k.longitude) : null,
        operatingHours: k.operating_hours || '8:00 AM - 10:00 PM Daily',
        status,
        doorLocked: Boolean(ms?.door_locked ?? k.door_locked),
        currentOrderId: ms?.current_order_id ?? k.current_order_id,
        currentActivity: ms?.current_activity || k.current_activity || 'Idle',
        lastHeartbeat: hb,
        ...buildKioskHealthFields(k, ms),
      };
    });

    res.json({ success: true, kiosks: formatted });
  } catch (err) {
    console.error('[Machine] Error fetching machine status:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

// Endpoint called by ESP32 microcontroller or Kiosk controller
export async function recordHeartbeat(req, res) {
  try {
    const body = req.body || {};
    const kioskId = body.kioskId || 'KIOSK-01-MAIN';
    const { kiosk, ms } = await loadKioskRecords(kioskId);
    const previousMap = kiosk || ms ? resolvePartsHealthMap(kiosk || { id: kioskId }, ms) : null;

    const incomingParts = parsePartsHealth(body.partsHealth);
    const pick = (...values) => values.find((v) => v !== undefined && v !== null && v !== '');
    const waterLevelPercent = clampPercent(
      pick(
        body.disinfectantLevelPercent,
        body.waterLevelPercent,
        incomingParts.disinfectantReservoir,
        ms?.water_level_pct,
        kiosk?.water_level_pct
      ),
      100
    );
    const soapLevelPercent = clampPercent(
      pick(
        body.deodorizerLevelPercent,
        body.soapLevelPercent,
        incomingParts.deodorizerReservoir,
        ms?.soap_level_pct,
        kiosk?.soap_level_pct
      ),
      100
    );

    const partsMap = {
      ...(previousMap || resolvePartsHealthMap({ id: kioskId })),
      ...incomingParts,
      disinfectantReservoir: waterLevelPercent,
      deodorizerReservoir: soapLevelPercent,
    };

    const state = {
      status: body.status || 'online',
      doorLocked: Boolean(body.doorLocked),
      waterLevelPercent,
      soapLevelPercent,
      currentOrderId: body.currentOrderId ?? null,
      currentActivity: body.currentActivity || 'Idle',
      errorCode: body.errorCode ?? null,
      partsMap,
    };

    await persistMachineState(kioskId, state);

    const db = await getDbConnection();
    if (db && (state.errorCode || waterLevelPercent < 20 || soapLevelPercent < 20)) {
      await db.query('INSERT INTO machine_logs (kiosk_id, event_type, details) VALUES (?, ?, ?)', [
        kioskId,
        state.errorCode ? 'error' : 'refill_needed',
        JSON.stringify(body),
      ]);
    }

    const payload = buildMachinePayload(kioskId, state);

    // Real-time broadcast to connected apps (scoped to kiosk owners)
    const ownerIds = await getKioskOwnerIds(kioskId);
    broadcastMachineStatus(payload, ownerIds);
    emitHealthAlerts(kioskId, previousMap, partsMap, ownerIds);

    if (state.errorCode) {
      broadcastAlert(
        {
          type: 'error',
          message: `Hardware Error [${state.errorCode}] on ${kioskId}`,
          time: new Date().toISOString(),
        },
        ownerIds
      );
      sendPushNotification(
        '🚨 Machine Error Detected',
        `Hardware Error Code: ${state.errorCode} on Kiosk ${kioskId}`,
        { kioskId, errorCode: state.errorCode }
      );
    }

    res.json({ success: true, message: 'Heartbeat recorded', kiosk: payload });
  } catch (err) {
    console.error('[Machine] Error recording heartbeat:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * Register the physical location coordinates and address for an owner's kiosk.
 * Marks the owner's onboarding as completed.
 */
export async function registerKioskLocation(req, res) {
  try {
    const userId = req.user.id;
    const { kioskId, latitude, longitude, address, barangay, city = 'Zamboanga City', locationName } = req.body;

    if (!hasValidCoordinates(latitude, longitude)) {
      return res.status(400).json({
        success: false,
        message: 'Valid latitude and longitude coordinates are required.',
      });
    }

    if (!address || !String(address).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Street or place address description is required.',
      });
    }

    const numLat = Number(latitude);
    const numLng = Number(longitude);
    const cleanAddress = String(address).trim();
    const cleanCity = String(city).trim() || 'Zamboanga City';
    const cleanBarangay = barangay ? String(barangay).trim() : '';
    const cleanLocation = locationName && String(locationName).trim()
      ? String(locationName).trim()
      : (cleanBarangay ? `${cleanAddress}, Brgy. ${cleanBarangay}` : cleanAddress);

    // Determine target kiosk ID:
    const authorizedKioskIds = await getAuthorizedKioskIdsForUser(req.user);
    let targetKioskId = kioskId;

    if (!targetKioskId && authorizedKioskIds && authorizedKioskIds.length > 0) {
      targetKioskId = authorizedKioskIds[0];
    }

    const db = await getDbConnection();
    let updatedKiosk = null;

    // If owner has no assigned kiosk yet, auto-provision their dedicated kiosk
    if (!targetKioskId) {
      const cleanUname = (req.user.username || 'OWNER').toUpperCase().replace(/[^A-Z0-9]/g, '');
      targetKioskId = `KIOSK-${cleanUname}-01`;

      const newKiosk = {
        id: targetKioskId,
        name: `KixCleen Vendo — ${req.user.fullName || req.user.username || 'Owner'} Station`,
        city: cleanCity,
        address: cleanAddress,
        location: cleanLocation,
        latitude: numLat,
        longitude: numLng,
        status: 'online',
        is_active: 1,
        is_public: 1,
        operating_hours: '8:00 AM - 10:00 PM Daily',
        services_offered: DEFAULT_SERVICES_OFFERED,
        door_locked: 0,
        water_level_pct: 100,
        soap_level_pct: 100,
        current_activity: 'Idle - Ready for customer',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      if (db) {
        await db.query(
          `INSERT INTO kiosks (id, name, city, address, location, latitude, longitude, status, is_active, is_public, operating_hours, services_offered)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'online', 1, 1, ?, ?)
           ON DUPLICATE KEY UPDATE latitude = VALUES(latitude), longitude = VALUES(longitude), address = VALUES(address), city = VALUES(city), location = VALUES(location)`,
          [targetKioskId, newKiosk.name, cleanCity, cleanAddress, cleanLocation, numLat, numLng, newKiosk.operating_hours, newKiosk.services_offered]
        );
        await db.query(
          `INSERT IGNORE INTO kiosk_owners (kiosk_id, buyer_id, assigned_by, notes)
           VALUES (?, ?, ?, 'Auto-provisioned on owner onboarding')`,
          [targetKioskId, userId, userId]
        );
      } else {
        const existingKiosk = memoryStore.kiosks.find((k) => k.id === targetKioskId);
        if (!existingKiosk) {
          memoryStore.kiosks.push(newKiosk);
        } else {
          existingKiosk.latitude = numLat;
          existingKiosk.longitude = numLng;
          existingKiosk.address = cleanAddress;
          existingKiosk.city = cleanCity;
          existingKiosk.location = cleanLocation;
        }
        const existingKo = memoryStore.kiosk_owners.find(
          (ko) => ko.kiosk_id === targetKioskId && ko.buyer_id === userId
        );
        if (!existingKo) {
          memoryStore.kiosk_owners.push({
            id: Date.now(),
            kiosk_id: targetKioskId,
            buyer_id: userId,
            assigned_by: userId,
            notes: 'Auto-provisioned on owner onboarding',
            assigned_at: new Date().toISOString(),
          });
        }
      }
      updatedKiosk = newKiosk;
    } else {
      if (authorizedKioskIds !== null && !authorizedKioskIds.includes(String(targetKioskId))) {
        return res.status(403).json({
          success: false,
          message: 'Permission denied. You cannot modify a kiosk not assigned to your account.',
        });
      }
    }

    // Save the coordinates on the submitted kiosk only.
    if (db) {
      await db.query(
        `UPDATE kiosks
         SET latitude = ?, longitude = ?, address = ?, city = ?, location = ?, updated_at = NOW()
         WHERE id = ?`,
        [numLat, numLng, cleanAddress, cleanCity, cleanLocation, targetKioskId]
      );
      const [kRows] = await db.query('SELECT * FROM kiosks WHERE id = ? LIMIT 1', [targetKioskId]);
      if (kRows.length > 0) updatedKiosk = kRows[0];
    } else {
      const kiosk = memoryStore.kiosks.find((k) => k.id === targetKioskId);
      if (kiosk) {
        kiosk.latitude = numLat;
        kiosk.longitude = numLng;
        kiosk.address = cleanAddress;
        kiosk.city = cleanCity;
        kiosk.location = cleanLocation;
        kiosk.updated_at = new Date().toISOString();
        updatedKiosk = kiosk;
      }
    }

    // Recalculate which assigned kiosks still need a location. Onboarding completes only
    // once every kiosk has one, and stays completed for owners who already finished it.
    const ownerKioskIds = (await getAuthorizedKioskIdsForUser(req.user)) || [];
    const pendingLocationKioskIds = await getPendingLocationKioskIds(req.user, ownerKioskIds);

    let alreadyCompleted = false;
    if (db) {
      const [uRows] = await db.query('SELECT onboarding_completed FROM users WHERE id = ? LIMIT 1', [userId]);
      alreadyCompleted = Boolean(Number(uRows[0]?.onboarding_completed));
    } else {
      const u = memoryStore.users.find((row) => row.id === userId);
      alreadyCompleted = u?.onboarding_completed === 1 || u?.onboarding_completed === true;
    }
    const onboardingCompleted = alreadyCompleted || pendingLocationKioskIds.length === 0;

    if (onboardingCompleted && !alreadyCompleted) {
      if (db) {
        await db.query('UPDATE users SET onboarding_completed = 1, updated_at = NOW() WHERE id = ?', [userId]);
      } else {
        const u = memoryStore.users.find((row) => row.id === userId);
        if (u) {
          u.onboarding_completed = 1;
          u.updated_at = new Date().toISOString();
        }
      }
    }
    if (!db) saveMemoryStore();

    const remainingCount = pendingLocationKioskIds.length;
    let message;
    if (alreadyCompleted) {
      message = 'Kiosk location updated.';
    } else if (onboardingCompleted) {
      message = 'Kiosk location saved. Onboarding completed!';
    } else {
      message =
        remainingCount === 1
          ? 'Kiosk location saved. 1 more kiosk still needs a location.'
          : `Kiosk location saved. ${remainingCount} more kiosks still need a location.`;
    }

    res.json({
      success: true,
      message,
      onboardingCompleted,
      pendingLocationKioskIds,
      remainingCount,
      kiosk: {
        id: targetKioskId,
        name: updatedKiosk?.name || targetKioskId,
        latitude: numLat,
        longitude: numLng,
        address: cleanAddress,
        barangay: cleanBarangay,
        city: cleanCity,
        location: cleanLocation,
      },
    });
  } catch (err) {
    console.error('[Machine] registerKioskLocation error:', err);
    res.status(500).json({ success: false, message: 'Internal server error while saving kiosk location.' });
  }
}

/**
 * POST /api/machine/skip-location
 * Allows an owner to skip kiosk location setup during first-time onboarding and finish it later in Settings.
 */
export async function skipKioskLocationSetup(req, res) {
  try {
    const userId = req.user.id;
    const db = await getDbConnection();

    if (db) {
      await db.query('UPDATE users SET onboarding_completed = 1, updated_at = NOW() WHERE id = ?', [userId]);
    } else {
      const u = memoryStore.users.find((row) => row.id === userId);
      if (u) {
        u.onboarding_completed = 1;
        u.updated_at = new Date().toISOString();
      }
      saveMemoryStore();
    }

    const ownerKioskIds = (await getAuthorizedKioskIdsForUser(req.user)) || [];
    const pendingLocationKioskIds = await getPendingLocationKioskIds(req.user, ownerKioskIds);

    res.json({
      success: true,
      message: 'Location setup skipped. You can set your kiosk location anytime in Settings.',
      onboardingCompleted: true,
      pendingLocationKioskIds,
    });
  } catch (err) {
    console.error('[Machine] skipKioskLocationSetup error:', err);
    res.status(500).json({ success: false, message: 'Internal server error while skipping location setup.' });
  }
}
