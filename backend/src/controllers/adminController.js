import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import {
  getDbConnection,
  memoryStore,
  saveMemoryStore,
  hasValidCoordinates,
  normalizeShoeType,
  normalizeServices,
  normalizeAddons,
} from '../config/db.js';
import {
  DEFAULT_SERVICES_OFFERED,
  HARDWARE_PART_KEYS,
  buildKioskHealthFields,
  computeOverallHealth,
  parsePartsHealth,
  resolvePartsHealthMap,
  normalizeServicesOffered,
} from '../config/hardwareParts.js';
import {
  getKioskOwnerIds,
  persistMachineState,
  buildMachinePayload,
  emitHealthAlerts,
} from './machineController.js';
import { broadcastMachineStatus } from '../services/socket.js';
import { hashInviteToken } from './authController.js';
import { sendBuyerInvitationEmail, getFrontendBaseUrl, getPrimaryLanIp } from '../services/emailService.js';

const KIOSK_BASE_URL = process.env.KIOSK_BASE_URL || 'http://localhost:8081';

function getDynamicLauncherUrl(kioskId) {
  const cleanId = String(kioskId || '').trim().toUpperCase();
  const lanIp = getPrimaryLanIp();
  return cleanId
    ? `http://${lanIp}:3000/api/launcher/kiosk?kioskId=${encodeURIComponent(cleanId)}`
    : `http://${lanIp}:3000/api/launcher/kiosk`;
}

function parseCoordinate(val, min, max, label) {
  if (val === null || val === undefined || val === '') {
    return { value: null, error: null };
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    return {
      value: null,
      error: `Invalid ${label}: must be a number between ${min} and ${max}.`,
    };
  }
  return { value: Number(num.toFixed(7)), error: null };
}

async function fetchAllDataForAdmin() {
  const db = await getDbConnection();
  if (db) {
    const [users] = await db.query(
      'SELECT id, username, email, full_name, phone, company_name, role, is_active, account_status, invite_expires_at, created_at, updated_at FROM users ORDER BY created_at DESC'
    );
    const [kiosks] = await db.query('SELECT * FROM kiosks ORDER BY created_at ASC');
    const [owners] = await db.query('SELECT * FROM kiosk_owners ORDER BY assigned_at DESC');
    const [machineStatuses] = await db.query('SELECT * FROM machine_status');
    const [transactions] = await db.query('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 50');
    return {
      db,
      users,
      kiosks,
      owners,
      machineStatuses,
      transactions: transactions || [],
      inquiries: memoryStore.inquiries || [],
    };
  } else {
    saveMemoryStore();
    return {
      db: null,
      users: memoryStore.users,
      kiosks: memoryStore.kiosks,
      owners: memoryStore.kiosk_owners,
      machineStatuses: memoryStore.machine_status,
      transactions: memoryStore.transactions || [],
      inquiries: memoryStore.inquiries || [],
    };
  }
}

function formatAdminKiosk(k, owners, users, machineStatuses) {
  const ms = machineStatuses.find((m) => m.kiosk_id === k.id);
  const ownerRow = owners.find((o) => o.kiosk_id === k.id);
  const buyer = ownerRow ? users.find((u) => u.id === ownerRow.buyer_id) : null;

  const validCoords = hasValidCoordinates(k.latitude, k.longitude);
  const status = ms?.status || k.status || 'offline';

  return {
    id: k.id,
    name: k.name,
    address: k.address || '',
    city: k.city || '',
    location: k.location || '',
    latitude: validCoords ? Number(k.latitude) : null,
    longitude: validCoords ? Number(k.longitude) : null,
    hasValidCoordinates: validCoords,
    status,
    isActive: Boolean(k.is_active ?? 1),
    isPublic: Boolean(k.is_public ?? 1),
    operatingHours: k.operating_hours || '8:00 AM - 10:00 PM Daily',
    servicesOffered: normalizeServicesOffered(k.services_offered),
    doorLocked: Boolean(ms?.door_locked ?? k.door_locked),
    ...buildKioskHealthFields(k, ms),
    currentOrderId: ms?.current_order_id ?? k.current_order_id ?? null,
    currentActivity: ms?.current_activity || k.current_activity || 'Idle',
    lastHeartbeat: ms?.last_heartbeat || k.last_heartbeat || null,
    createdAt: k.created_at,
    updatedAt: k.updated_at || k.created_at,
    owner: buyer
      ? {
          assignmentId: ownerRow.id,
          buyerId: buyer.id,
          fullName: buyer.full_name,
          email: buyer.email,
          username: buyer.username,
          companyName: buyer.company_name || null,
          isActive: Boolean(buyer.is_active),
          assignedAt: ownerRow.assigned_at,
          notes: ownerRow.notes || null,
        }
      : null,
  };
}

function formatAdminBuyer(u, owners, kiosks) {
  const userAssignments = owners.filter((o) => o.buyer_id === u.id);
  const assignedKiosks = userAssignments
    .map((o) => {
      const k = kiosks.find((kItem) => kItem.id === o.kiosk_id);
      if (!k) return null;
      return {
        id: k.id,
        name: k.name,
        city: k.city || '',
        address: k.address || k.location || '',
        status: k.status || 'offline',
        isActive: Boolean(k.is_active ?? 1),
        assignedAt: o.assigned_at,
        launcherUrl: getDynamicLauncherUrl(k.id),
      };
    })
    .filter(Boolean);

  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.full_name,
    phone: u.phone || '',
    companyName: u.company_name || '',
    role: u.role === 'owner' ? 'buyer' : u.role,
    isActive: Boolean(u.is_active),
    accountStatus: !u.is_active
      ? 'deactivated'
      : u.account_status || 'active',
    isSetupComplete: Boolean(u.password_hash || u.account_status === 'active'),
    setupStatus: (u.password_hash || u.account_status === 'active') ? 'done' : 'not_done',
    inviteExpiresAt: u.invite_expires_at || null,
    assignedKiosksCount: assignedKiosks.length,
    assignedKiosks,
    createdAt: u.created_at,
    updatedAt: u.updated_at || u.created_at,
  };
}

/**
 * GET /api/admin/overview
 */
export async function getAdminOverview(req, res) {
  try {
    const { users, kiosks, owners, machineStatuses, transactions, inquiries } = await fetchAllDataForAdmin();

    const formattedKiosks = kiosks.map((k) =>
      formatAdminKiosk(k, owners, users, machineStatuses)
    );
    const buyers = users
      .filter((u) => u.role === 'buyer' || u.role === 'owner')
      .map((u) => formatAdminBuyer(u, owners, kiosks));

    const activeKiosks = formattedKiosks.filter((k) => k.isActive).length;
    const inactiveKiosks = formattedKiosks.filter((k) => !k.isActive).length;
    const assignedKiosks = formattedKiosks.filter((k) => k.owner !== null).length;
    const unassignedKiosks = formattedKiosks.filter((k) => k.owner === null).length;

    const statusBreakdown = {
      online: formattedKiosks.filter((k) => k.isActive && k.status === 'online').length,
      busy: formattedKiosks.filter((k) => k.isActive && k.status === 'busy').length,
      maintenance: formattedKiosks.filter((k) => k.isActive && k.status === 'maintenance').length,
      offline: formattedKiosks.filter((k) => !k.isActive || k.status === 'offline' || k.status === 'error').length,
    };

    const activeBuyers = buyers.filter((b) => b.isActive && b.accountStatus === 'active').length;
    const invitedBuyers = buyers.filter((b) => b.accountStatus === 'invited').length;
    const deactivatedBuyers = buyers.filter((b) => !b.isActive || b.accountStatus === 'deactivated').length;

    // Advanced Telemetry Statistics
    const completedTx = (transactions || []).filter(
      (t) => t.payment_status === 'paid' || t.cleaning_status === 'completed'
    );
    const totalRevenue = completedTx.reduce((sum, t) => sum + Number(t.total_amount || 0), 0);
    const totalOrders = completedTx.length;

    // Cleaning services per order: Brush Cleaning, Sanitizing & Deodorizing, or both (combo)
    const serviceDistribution = {
      brush: 0,
      sanitizing: 0,
      disinfectant: 0,
      deodorizer: 0,
      combo: 0,
      dryerAddon: 0,
    };
    for (const t of completedTx) {
      const ids = normalizeServices(t.services, t.service_tier, t.service_name).map((sv) => sv.id);
      if (ids.includes('brush') && ids.includes('sanitizing')) {
        serviceDistribution.combo += 1;
      } else if (ids.includes('brush')) {
        serviceDistribution.brush += 1;
      } else {
        serviceDistribution.sanitizing += 1;
      }
      if (ids.includes('sanitizing')) {
        serviceDistribution.disinfectant += 1;
        serviceDistribution.deodorizer += 1;
      }
      if (normalizeAddons(t.addons).length > 0) serviceDistribution.dryerAddon += 1;
    }

    // Orders per shoe type, keyed by the shoe type's display name (includes custom admin types)
    const shoeTypes = [...(memoryStore.shoe_types || [])].sort(
      (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0)
    );
    const categoryDistribution = {};
    const categoryRevenue = {};
    shoeTypes.forEach((st) => {
      categoryDistribution[st.name] = 0;
      categoryRevenue[st.name] = 0;
    });
    for (const t of completedTx) {
      const name = normalizeShoeType(t.shoe_type);
      categoryDistribution[name] = (categoryDistribution[name] || 0) + 1;
      categoryRevenue[name] = (categoryRevenue[name] || 0) + Number(t.total_amount || 0);
    }
    const categoryBreakdown = Object.keys(categoryDistribution).map((name) => {
      const st = shoeTypes.find((item) => item.name === name);
      return {
        id: st?.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name,
        count: categoryDistribution[name],
        revenue: categoryRevenue[name],
        imageUrl: st?.image_url || null,
        isActive: st ? Boolean(st.is_active ?? 1) : false,
      };
    });

    // Cleaning cycles by 2-hour period (8am-10pm) for the overview bar chart
    const periods = [8, 10, 12, 14, 16, 18, 20];
    const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;
    const hourlyActivity = periods.map((startHour) => ({
      label: hourLabel(startHour),
      rangeLabel: `${hourLabel(startHour)} - ${hourLabel(startHour + 2)}`,
      startHour,
      endHour: startHour + 2,
      orders: 0,
      revenue: 0,
    }));
    for (const t of completedTx) {
      const when = new Date(t.created_at || t.started_at || Date.now());
      if (Number.isNaN(when.getTime())) continue;
      const hour = when.getHours();
      const idx = Math.min(periods.length - 1, Math.max(0, Math.floor((hour - 8) / 2)));
      hourlyActivity[idx].orders += 1;
      hourlyActivity[idx].revenue += Number(t.total_amount || 0);
    }

    const average = (values, fallback) => {
      const valid = values.filter(Number.isFinite);
      return valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : fallback;
    };
    const avgWater = average(formattedKiosks.map((k) => k.disinfectantLevelPercent), 88);
    const avgSoap = average(formattedKiosks.map((k) => k.deodorizerLevelPercent), 92);
    const fleetHealthPercent = average(formattedKiosks.map((k) => k.overallHealthPercent), 95);

    const uptimePct = formattedKiosks.length > 0
      ? Math.round(((statusBreakdown.online + statusBreakdown.busy) / formattedKiosks.length) * 100)
      : 95;

    const recentActivity = (transactions || []).slice(0, 8).map((t) => ({
      id: t.id,
      orderId: t.order_id,
      kioskId: t.kiosk_id,
      serviceName: normalizeServices(t.services, t.service_tier, t.service_name)
        .map((sv) => sv.name)
        .join(' + '),
      shoeType: normalizeShoeType(t.shoe_type),
      amount: Number(t.total_amount || 0),
      paymentMethod: t.payment_method || 'coins',
      status: t.cleaning_status || 'completed',
      timestamp: t.created_at || t.started_at,
    }));

    const pendingInquiriesCount = (inquiries || []).filter((i) => i.status === 'pending').length;

    res.json({
      success: true,
      overview: {
        totalKiosks: formattedKiosks.length,
        activeKiosks,
        inactiveKiosks,
        assignedKiosks,
        unassignedKiosks,
        statusBreakdown,
        totalBuyers: buyers.length,
        activeBuyers,
        invitedBuyers,
        deactivatedBuyers,
        kiosks: formattedKiosks,
        recentBuyers: buyers.slice(0, 5),
        // Live fleet statistics
        fleetCity: 'Zamboanga City',
        totalRevenue,
        totalOrders,
        uptimePct,
        serviceDistribution,
        categoryDistribution,
        categoryBreakdown,
        hourlyActivity,
        fleetHealthPercent,
        fleetConsumables: {
          disinfectantPercent: avgWater,
          deodorizerPercent: avgSoap,
          waterPercent: avgWater,
          soapPercent: avgSoap,
        },
        recentActivity,
        pendingInquiriesCount,
      },
    });
  } catch (err) {
    console.error('[Admin] Error fetching overview:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * GET /api/admin/kiosks
 */
export async function getAdminKiosks(req, res) {
  try {
    const { users, kiosks, owners, machineStatuses } = await fetchAllDataForAdmin();
    const formatted = kiosks.map((k) =>
      formatAdminKiosk(k, owners, users, machineStatuses)
    );
    res.json({
      success: true,
      count: formatted.length,
      kiosks: formatted,
    });
  } catch (err) {
    console.error('[Admin] Error listing kiosks:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * POST /api/admin/kiosks
 */
export async function createAdminKiosk(req, res) {
  try {
    const {
      id,
      name,
      address = '',
      city = '',
      location = '',
      latitude = null,
      longitude = null,
      status = 'online',
      isActive = true,
      isPublic = true,
      operatingHours = '8:00 AM - 10:00 PM Daily',
      servicesOffered = DEFAULT_SERVICES_OFFERED,
      buyerId = null,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Kiosk name is required.',
      });
    }

    if (!address && !location) {
      return res.status(400).json({
        success: false,
        message: 'Kiosk street address or location description is required.',
      });
    }

    const latCheck = parseCoordinate(latitude, -90, 90, 'latitude');
    if (latCheck.error) {
      return res.status(400).json({ success: false, message: latCheck.error });
    }
    const lngCheck = parseCoordinate(longitude, -180, 180, 'longitude');
    if (lngCheck.error) {
      return res.status(400).json({ success: false, message: lngCheck.error });
    }

    if ((latCheck.value !== null && lngCheck.value === null) || (latCheck.value === null && lngCheck.value !== null)) {
      return res.status(400).json({
        success: false,
        message: 'Both latitude and longitude must be provided together, or both left blank.',
      });
    }

    const kioskId = (id && String(id).trim().toUpperCase()) || `KIOSK-${Date.now().toString().slice(-5)}`;
    const cleanName = String(name).trim();
    const cleanAddress = String(address || location).trim();
    const cleanCity = String(city || 'Zamboanga City').trim();
    const cleanLocation = String(location || address).trim();
    const validStatuses = ['online', 'offline', 'busy', 'error', 'maintenance'];
    const cleanStatus = validStatuses.includes(status) ? status : 'online';

    const db = await getDbConnection();

    if (db) {
      const [existing] = await db.query('SELECT id FROM kiosks WHERE id = ? LIMIT 1', [kioskId]);
      if (existing.length > 0) {
        return res.status(409).json({
          success: false,
          message: `A kiosk with ID '${kioskId}' is already registered.`,
        });
      }

      await db.query(
        `INSERT INTO kiosks 
         (id, name, address, city, location, latitude, longitude, status, is_active, is_public, operating_hours, services_offered, door_locked, water_level_pct, soap_level_pct, current_activity, last_heartbeat)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, 100, 100, 'Idle - Ready for customer', NOW())`,
        [
          kioskId,
          cleanName,
          cleanAddress,
          cleanCity,
          cleanLocation,
          latCheck.value,
          lngCheck.value,
          cleanStatus,
          Boolean(isActive),
          Boolean(isPublic),
          operatingHours,
          servicesOffered,
        ]
      );

      await db.query(
        `INSERT INTO machine_status (kiosk_id, status, door_locked, water_level_pct, soap_level_pct, current_activity, last_heartbeat)
         VALUES (?, ?, FALSE, 100, 100, 'Idle - Ready for customer', NOW())
         ON DUPLICATE KEY UPDATE status = VALUES(status)`,
        [kioskId, cleanStatus]
      );

      if (buyerId) {
        await db.query(
          'INSERT INTO kiosk_owners (kiosk_id, buyer_id, assigned_by, notes) VALUES (?, ?, ?, ?)',
          [kioskId, buyerId, req.user.id, 'Assigned during kiosk registration']
        );
      }
    } else {
      if (memoryStore.kiosks.some((k) => k.id.toLowerCase() === kioskId.toLowerCase())) {
        return res.status(409).json({
          success: false,
          message: `A kiosk with ID '${kioskId}' is already registered.`,
        });
      }

      const nowIso = new Date().toISOString();
      memoryStore.kiosks.push({
        id: kioskId,
        name: cleanName,
        address: cleanAddress,
        city: cleanCity,
        location: cleanLocation,
        latitude: latCheck.value,
        longitude: lngCheck.value,
        status: cleanStatus,
        is_active: isActive ? 1 : 0,
        is_public: isPublic ? 1 : 0,
        operating_hours: operatingHours,
        services_offered: servicesOffered,
        door_locked: 0,
        water_level_pct: 100,
        soap_level_pct: 100,
        current_order_id: null,
        current_activity: 'Idle - Ready for customer',
        last_heartbeat: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      });

      memoryStore.machine_status.push({
        kiosk_id: kioskId,
        status: cleanStatus,
        door_locked: 0,
        water_level_pct: 100,
        soap_level_pct: 100,
        current_order_id: null,
        current_activity: 'Idle - Ready for customer',
        error_code: null,
        last_heartbeat: nowIso,
        updated_at: nowIso,
      });

      if (buyerId) {
        memoryStore.kiosk_owners.push({
          id: Date.now(),
          kiosk_id: kioskId,
          buyer_id: buyerId,
          assigned_by: req.user.id,
          notes: 'Assigned during kiosk registration',
          assigned_at: nowIso,
        });
      }
    }

    const { users, kiosks, owners, machineStatuses } = await fetchAllDataForAdmin();
    const createdRaw = kiosks.find((k) => k.id === kioskId);

    res.status(201).json({
      success: true,
      message: `Kiosk '${cleanName}' (${kioskId}) registered successfully.`,
      kiosk: formatAdminKiosk(createdRaw, owners, users, machineStatuses),
    });
  } catch (err) {
    console.error('[Admin] Error creating kiosk:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PUT /api/admin/kiosks/:id
 */
export async function updateAdminKiosk(req, res) {
  try {
    const { id } = req.params;
    const {
      name,
      address,
      city,
      location,
      latitude,
      longitude,
      status,
      isActive,
      isPublic,
      operatingHours,
      servicesOffered,
    } = req.body;

    const latCheck = parseCoordinate(latitude, -90, 90, 'latitude');
    if (latCheck.error) {
      return res.status(400).json({ success: false, message: latCheck.error });
    }
    const lngCheck = parseCoordinate(longitude, -180, 180, 'longitude');
    if (lngCheck.error) {
      return res.status(400).json({ success: false, message: lngCheck.error });
    }

    if ((latCheck.value !== null && lngCheck.value === null) || (latCheck.value === null && lngCheck.value !== null)) {
      return res.status(400).json({
        success: false,
        message: 'Both latitude and longitude must be provided together, or both left blank.',
      });
    }

    const db = await getDbConnection();

    if (db) {
      const [rows] = await db.query('SELECT * FROM kiosks WHERE id = ? LIMIT 1', [id]);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Kiosk not found.' });
      }
      const existing = rows[0];

      const nextName = name !== undefined ? String(name).trim() : existing.name;
      const nextAddress = address !== undefined ? String(address).trim() : existing.address;
      const nextCity = city !== undefined ? String(city).trim() : existing.city;
      const nextLocation = location !== undefined ? String(location).trim() : existing.location;
      const nextLat = latitude !== undefined ? latCheck.value : existing.latitude;
      const nextLng = longitude !== undefined ? lngCheck.value : existing.longitude;
      const nextStatus = status !== undefined ? status : existing.status;
      const nextActive = isActive !== undefined ? Boolean(isActive) : Boolean(existing.is_active);
      const nextPublic = isPublic !== undefined ? Boolean(isPublic) : Boolean(existing.is_public);
      const nextHours = operatingHours !== undefined ? operatingHours : existing.operating_hours;
      const nextServices = servicesOffered !== undefined ? servicesOffered : existing.services_offered;

      await db.query(
        `UPDATE kiosks
         SET name = ?, address = ?, city = ?, location = ?, latitude = ?, longitude = ?, status = ?, is_active = ?, is_public = ?, operating_hours = ?, services_offered = ?
         WHERE id = ?`,
        [
          nextName,
          nextAddress,
          nextCity,
          nextLocation,
          nextLat,
          nextLng,
          nextStatus,
          nextActive,
          nextPublic,
          nextHours,
          nextServices,
          id,
        ]
      );

      if (status !== undefined) {
        await db.query('UPDATE machine_status SET status = ? WHERE kiosk_id = ?', [nextStatus, id]);
      }
    } else {
      const k = memoryStore.kiosks.find((item) => item.id === id);
      if (!k) {
        return res.status(404).json({ success: false, message: 'Kiosk not found.' });
      }

      if (name !== undefined) k.name = String(name).trim();
      if (address !== undefined) k.address = String(address).trim();
      if (city !== undefined) k.city = String(city).trim();
      if (location !== undefined) k.location = String(location).trim();
      if (latitude !== undefined) k.latitude = latCheck.value;
      if (longitude !== undefined) k.longitude = lngCheck.value;
      if (status !== undefined) {
        k.status = status;
        const ms = memoryStore.machine_status.find((m) => m.kiosk_id === id);
        if (ms) ms.status = status;
      }
      if (isActive !== undefined) k.is_active = isActive ? 1 : 0;
      if (isPublic !== undefined) k.is_public = isPublic ? 1 : 0;
      if (operatingHours !== undefined) k.operating_hours = operatingHours;
      if (servicesOffered !== undefined) k.services_offered = servicesOffered;
      k.updated_at = new Date().toISOString();
    }

    const { users, kiosks, owners, machineStatuses } = await fetchAllDataForAdmin();
    const updatedRaw = kiosks.find((k) => k.id === id);

    res.json({
      success: true,
      message: 'Kiosk updated successfully.',
      kiosk: formatAdminKiosk(updatedRaw, owners, users, machineStatuses),
    });
  } catch (err) {
    console.error('[Admin] Error updating kiosk:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PATCH /api/admin/kiosks/:id/status
 */
export async function updateAdminKioskStatus(req, res) {
  try {
    const { id } = req.params;
    const { status, isActive, isPublic } = req.body;

    const db = await getDbConnection();
    if (db) {
      const [rows] = await db.query('SELECT * FROM kiosks WHERE id = ? LIMIT 1', [id]);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Kiosk not found.' });
      }
      const existing = rows[0];
      const nextStatus = status !== undefined ? status : existing.status;
      const nextActive = isActive !== undefined ? Boolean(isActive) : Boolean(existing.is_active);
      const nextPublic = isPublic !== undefined ? Boolean(isPublic) : Boolean(existing.is_public);

      await db.query(
        'UPDATE kiosks SET status = ?, is_active = ?, is_public = ? WHERE id = ?',
        [nextStatus, nextActive, nextPublic, id]
      );
      if (status !== undefined) {
        await db.query('UPDATE machine_status SET status = ? WHERE kiosk_id = ?', [nextStatus, id]);
      }
    } else {
      const k = memoryStore.kiosks.find((item) => item.id === id);
      if (!k) {
        return res.status(404).json({ success: false, message: 'Kiosk not found.' });
      }
      if (status !== undefined) {
        k.status = status;
        const ms = memoryStore.machine_status.find((m) => m.kiosk_id === id);
        if (ms) ms.status = status;
      }
      if (isActive !== undefined) k.is_active = isActive ? 1 : 0;
      if (isPublic !== undefined) k.is_public = isPublic ? 1 : 0;
      k.updated_at = new Date().toISOString();
    }

    const { users, kiosks, owners, machineStatuses } = await fetchAllDataForAdmin();
    const updatedRaw = kiosks.find((k) => k.id === id);

    res.json({
      success: true,
      message: 'Kiosk status updated.',
      kiosk: formatAdminKiosk(updatedRaw, owners, users, machineStatuses),
    });
  } catch (err) {
    console.error('[Admin] Error updating kiosk status:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * GET /api/admin/buyers
 */
export async function getAdminBuyers(req, res) {
  try {
    const { users, kiosks, owners } = await fetchAllDataForAdmin();
    const buyers = users
      .filter((u) => u.role === 'buyer' || u.role === 'owner')
      .map((u) => formatAdminBuyer(u, owners, kiosks));

    res.json({
      success: true,
      count: buyers.length,
      buyers,
    });
  } catch (err) {
    console.error('[Admin] Error listing buyers:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * POST /api/admin/buyers
 * Implements the Buyer Account Creation Workflow:
 * - Supports either direct password setup by Super Admin (account active immediately)
 *   or invitation-based setup (one-time token & setup email when no password is provided)
 * - Optionally assigns selected registered kiosks or provisions dedicated kiosks
 */
export async function createAdminBuyer(req, res) {
  try {
    const {
      fullName,
      email,
      username,
      password,
      phone = '',
      companyName = '',
      kioskIds = [],
      allowTransfer = false,
      createDedicatedKiosk = false,
      dedicatedKioskId,
      dedicatedKioskName,
      dedicatedKioskCity,
      dedicatedKioskAddress,
      kioskCount = 1,
      dedicatedKiosks = [],
    } = req.body;

    if (!fullName || !email) {
      return res.status(400).json({
        success: false,
        message: 'Buyer full name and email address are required.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
    }

    const hasDirectPassword =
      password !== undefined && password !== null && String(password) !== '';
    let passwordHash = null;
    if (hasDirectPassword) {
      const rawPassword = String(password);
      if (rawPassword.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'Password must be at least 6 characters.',
        });
      }
      passwordHash = await bcrypt.hash(rawPassword, 10);
    }

    const { db, users, kiosks, owners } = await fetchAllDataForAdmin();

    let cleanUsername = '';
    if (username && String(username).trim()) {
      cleanUsername = String(username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (!cleanUsername || cleanUsername.length < 3) {
        return res.status(400).json({
          success: false,
          message: 'Username must be at least 3 valid characters (letters, numbers, dots, dashes, or underscores).',
        });
      }
    } else {
      const base =
        cleanEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'buyer';
      const taken = new Set(users.map((u) => String(u.username || '').toLowerCase()));
      cleanUsername = base;
      let suffix = 2;
      while (taken.has(cleanUsername)) {
        cleanUsername = `${base}${suffix}`;
        suffix++;
      }
    }

    // Check duplicate email or username
    const duplicate = users.find(
      (u) =>
        u.email.toLowerCase() === cleanEmail ||
        u.username.toLowerCase() === cleanUsername
    );
    if (duplicate) {
      const conflictLabel =
        duplicate.email.toLowerCase() === cleanEmail
          ? `email '${cleanEmail}'`
          : `username '${cleanUsername}'`;
      return res.status(409).json({
        success: false,
        message: `An account with ${conflictLabel} already exists.`,
      });
    }

    const buyerId = `USR-BUYER-${Date.now().toString().slice(-6)}`;
    const rawInviteToken = hasDirectPassword ? null : crypto.randomBytes(24).toString('hex');
    const tokenHash = rawInviteToken ? hashInviteToken(rawInviteToken) : null;
    const expiresAtDate = hasDirectPassword ? null : new Date(Date.now() + 7 * 24 * 3600 * 1000); // 7 days

    // Dedicated Kiosk(s) Provisioning for this Owner (supports 1, 2, or more kiosks)
    const provisionedKiosks = [];
    const requestedKioskIds = Array.isArray(kioskIds)
      ? Array.from(new Set(kioskIds.map((id) => String(id || '').trim()).filter(Boolean)))
      : [];

    // Every provisioned kiosk starts without coordinates, so the owner's app asks for
    // each location during onboarding. Capped so a typo cannot create hundreds of kiosks.
    const MAX_DEDICATED_KIOSKS = 50;
    const numToProvision = Math.min(
      MAX_DEDICATED_KIOSKS,
      Math.max(
        1,
        Math.floor(Number(kioskCount)) ||
          (Array.isArray(dedicatedKiosks) && dedicatedKiosks.length > 0 ? dedicatedKiosks.length : 1)
      )
    );

    const shouldCreateDedicated = Boolean(
      createDedicatedKiosk === true ||
      createDedicatedKiosk === 'true' ||
      dedicatedKioskId ||
      dedicatedKioskName ||
      (Array.isArray(dedicatedKiosks) && dedicatedKiosks.length > 0) ||
      Number(kioskCount) > 1
    );

    if (shouldCreateDedicated) {
      const cleanBaseUsername = cleanUsername.toUpperCase().replace(/[^A-Z0-9]/g, '');

      for (let i = 1; i <= numToProvision; i++) {
        const itemConfig = Array.isArray(dedicatedKiosks) && dedicatedKiosks[i - 1] ? dedicatedKiosks[i - 1] : {};
        const suffix = String(i).padStart(2, '0');

        let targetKioskId =
          (itemConfig.id && String(itemConfig.id).trim().toUpperCase()) ||
          (i === 1 && dedicatedKioskId && String(dedicatedKioskId).trim().toUpperCase()) ||
          `KIOSK-${cleanBaseUsername}-${suffix}`;

        let counter = i;
        while (
          kiosks.some((k) => k.id.toLowerCase() === targetKioskId.toLowerCase()) ||
          provisionedKiosks.some((k) => k.id.toLowerCase() === targetKioskId.toLowerCase())
        ) {
          counter++;
          targetKioskId = `KIOSK-${cleanBaseUsername}-${String(counter).padStart(2, '0')}`;
        }

        const branchSuffix = numToProvision > 1 ? ` — Station ${i}` : ' Branch';
        const targetKioskName =
          (itemConfig.name && String(itemConfig.name).trim()) ||
          (i === 1 && dedicatedKioskName && String(dedicatedKioskName).trim()) ||
          `KixCleen Vendo — ${String(fullName).trim()}${branchSuffix}`;

        const targetCity =
          (itemConfig.city && String(itemConfig.city).trim()) ||
          (dedicatedKioskCity && String(dedicatedKioskCity).trim()) ||
          'Zamboanga City';

        const targetAddress =
          (itemConfig.address && String(itemConfig.address).trim()) ||
          (dedicatedKioskAddress && String(dedicatedKioskAddress).trim()) ||
          `Commercial Station ${i}`;

        const newKioskRecord = {
          id: targetKioskId,
          name: targetKioskName,
          city: targetCity,
          address: targetAddress,
          location: targetAddress,
          status: 'online',
          is_active: 1,
          is_public: 1,
          operating_hours: '8:00 AM - 10:00 PM Daily',
          services_offered: DEFAULT_SERVICES_OFFERED,
          door_locked: 0,
          water_level_pct: 100,
          soap_level_pct: 100,
          current_activity: 'Idle - Ready for customer',
        };

        provisionedKiosks.push(newKioskRecord);

        if (!requestedKioskIds.includes(targetKioskId)) {
          requestedKioskIds.push(targetKioskId);
        }
      }
    }

    // Primary provisioned kiosk for legacy single-kiosk response compatibility
    const provisionedKiosk = provisionedKiosks[0] || null;

    // Validate any other requested kiosk assignments if provided
    for (const kId of requestedKioskIds) {
      if (provisionedKiosks.some((pk) => pk.id === kId)) continue;
      const kExists = kiosks.some((k) => k.id === kId);
      if (!kExists) {
        return res.status(404).json({
          success: false,
          message: `Kiosk '${kId}' does not exist.`,
        });
      }
      const existingOwner = owners.find((o) => o.kiosk_id === kId);
      if (existingOwner && !allowTransfer) {
        const currentBuyer = users.find((u) => u.id === existingOwner.buyer_id);
        return res.status(409).json({
          success: false,
          message: `Kiosk '${kId}' is already assigned to ${currentBuyer?.full_name || existingOwner.buyer_id}. Enable ownership transfer to reassign it.`,
        });
      }
    }

    const accountStatus = hasDirectPassword ? 'active' : 'invited';

    if (db) {
      await db.query(
        `INSERT INTO users 
         (id, username, email, password_hash, full_name, phone, company_name, role, is_active, account_status, invite_token_hash, invite_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'buyer', TRUE, ?, ?, ?)`,
        [
          buyerId,
          cleanUsername,
          cleanEmail,
          passwordHash,
          String(fullName).trim(),
          String(phone).trim() || null,
          String(companyName).trim() || null,
          accountStatus,
          tokenHash,
          expiresAtDate,
        ]
      );

      for (const pk of provisionedKiosks) {
        await db.query(
          `INSERT INTO kiosks 
           (id, name, address, city, location, latitude, longitude, status, is_active, is_public, operating_hours, services_offered, door_locked, water_level_pct, soap_level_pct, current_activity, last_heartbeat)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, 'online', TRUE, TRUE, ?, ?, FALSE, 100, 100, 'Idle - Ready for customer', NOW())
           ON DUPLICATE KEY UPDATE name=VALUES(name), address=VALUES(address), city=VALUES(city)`,
          [
            pk.id,
            pk.name,
            pk.address,
            pk.city,
            pk.location,
            pk.operating_hours,
            pk.services_offered,
          ]
        );

        await db.query(
          `INSERT INTO machine_status (kiosk_id, status, door_locked, water_level_pct, soap_level_pct, current_activity, last_heartbeat)
           VALUES (?, 'online', FALSE, 100, 100, 'Idle - Ready for customer', NOW())
           ON DUPLICATE KEY UPDATE status = 'online'`,
          [pk.id]
        );
      }

      for (const kId of requestedKioskIds) {
        await db.query(
          `INSERT INTO kiosk_owners (kiosk_id, buyer_id, assigned_by, notes)
           VALUES (?, ?, ?, 'Kiosk assigned during buyer registration')
           ON DUPLICATE KEY UPDATE buyer_id = VALUES(buyer_id), assigned_by = VALUES(assigned_by), assigned_at = NOW()`,
          [kId, buyerId, req.user.id]
        );
      }
    } else {
      const nowIso = new Date().toISOString();
      memoryStore.users.unshift({
        id: buyerId,
        username: cleanUsername,
        email: cleanEmail,
        password_hash: passwordHash,
        full_name: String(fullName).trim(),
        phone: String(phone).trim() || null,
        company_name: String(companyName).trim() || null,
        role: 'buyer',
        is_active: 1,
        account_status: accountStatus,
        invite_token_hash: tokenHash,
        invite_expires_at: expiresAtDate ? expiresAtDate.toISOString() : null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      for (const pk of provisionedKiosks) {
        memoryStore.kiosks.push({
          ...pk,
          latitude: null,
          longitude: null,
          last_heartbeat: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        });

        memoryStore.machine_status.push({
          kiosk_id: pk.id,
          status: 'online',
          door_locked: 0,
          water_level_pct: 100,
          soap_level_pct: 100,
          current_order_id: null,
          current_activity: 'Idle - Ready for customer',
          error_code: null,
          last_heartbeat: nowIso,
          updated_at: nowIso,
        });
      }

      for (const kId of requestedKioskIds) {
        const existingIdx = memoryStore.kiosk_owners.findIndex((o) => o.kiosk_id === kId);
        if (existingIdx >= 0) {
          memoryStore.kiosk_owners[existingIdx].buyer_id = buyerId;
          memoryStore.kiosk_owners[existingIdx].assigned_by = req.user.id;
          memoryStore.kiosk_owners[existingIdx].assigned_at = nowIso;
        } else {
          memoryStore.kiosk_owners.push({
            id: Date.now() + Math.floor(Math.random() * 1000),
            kiosk_id: kId,
            buyer_id: buyerId,
            assigned_by: req.user.id,
            notes: 'Kiosk assigned during buyer registration',
            assigned_at: nowIso,
          });
        }
      }
    }

    const updatedData = await fetchAllDataForAdmin();
    const createdBuyer = updatedData.users.find((u) => u.id === buyerId);
    const invitationPath = rawInviteToken ? `/setup-account?token=${rawInviteToken}` : null;
    const frontendBase = getFrontendBaseUrl(req);
    const fullSetupUrl = invitationPath ? `${frontendBase}${invitationPath}` : null;

    const launcherUrl = getDynamicLauncherUrl(
      provisionedKiosk?.id || requestedKioskIds[0]
    );

    // Resolve details of all assigned kiosks for email / summary
    const assignedKiosksDetails = updatedData.kiosks.filter((k) =>
      requestedKioskIds.includes(k.id)
    );

    // Only dispatch setup invitation email when account awaits buyer-defined password
    const emailResult = hasDirectPassword
      ? { sent: false, skipped: true, reason: 'Password configured directly by administrator.' }
      : await sendBuyerInvitationEmail({
          to: cleanEmail,
          fullName: String(fullName).trim(),
          username: cleanUsername,
          setupUrl: fullSetupUrl,
          dedicatedKiosk: provisionedKiosk,
          assignedKiosks: assignedKiosksDetails,
          expiresAt: expiresAtDate.toISOString(),
        });

    const kioskSummaryLabel =
      requestedKioskIds.length > 1
        ? `${requestedKioskIds.length} kiosks (${requestedKioskIds.join(', ')})`
        : provisionedKiosk?.id || requestedKioskIds[0] || '';

    const successMessage = hasDirectPassword
      ? kioskSummaryLabel
        ? `Buyer account created for ${String(fullName).trim()} and assigned to ${kioskSummaryLabel}. The account is active and ready to sign in.`
        : `Buyer account created for ${String(fullName).trim()}. The account is active and ready to sign in.`
      : emailResult.sent
      ? `Owner account created for ${fullName}${kioskSummaryLabel ? ` with ${kioskSummaryLabel}` : ''}. Invitation email sent to ${cleanEmail}.`
      : `Owner account created for ${fullName}${kioskSummaryLabel ? ` with ${kioskSummaryLabel}` : ''}.`;

    res.status(201).json({
      success: true,
      message: successMessage,
      buyer: formatAdminBuyer(createdBuyer, updatedData.owners, updatedData.kiosks),
      dedicatedKiosk: provisionedKiosk
        ? {
            id: provisionedKiosk.id,
            name: provisionedKiosk.name,
            city: provisionedKiosk.city,
            address: provisionedKiosk.address,
            launcherUrl,
          }
        : null,
      provisionedKiosks: provisionedKiosks.map((k) => ({
        id: k.id,
        name: k.name,
        city: k.city,
        address: k.address,
        launcherUrl: getDynamicLauncherUrl(k.id),
      })),
      launcherUrl,
      emailResult,
      invitation: rawInviteToken
        ? {
            token: rawInviteToken,
            setupPath: invitationPath,
            setupUrl: fullSetupUrl,
            expiresAt: expiresAtDate.toISOString(),
          }
        : null,
    });
  } catch (err) {
    console.error('[Admin] Error creating buyer:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PUT /api/admin/buyers/:id
 */
export async function updateAdminBuyer(req, res) {
  try {
    const { id } = req.params;
    const { fullName, email, username, phone, companyName, kioskIds } = req.body;

    const { db, users, kiosks, owners } = await fetchAllDataForAdmin();
    const target = users.find((u) => u.id === id);

    if (!target) {
      return res.status(404).json({ success: false, message: 'Buyer account not found.' });
    }

    const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : target.email;
    const nextUsername = username !== undefined ? String(username).trim() : target.username;
    const nextFullName = fullName !== undefined ? String(fullName).trim() : target.full_name;
    const nextPhone = phone !== undefined ? String(phone).trim() : target.phone || '';
    const nextCompany = companyName !== undefined ? String(companyName).trim() : target.company_name || '';

    const conflict = users.find(
      (u) =>
        u.id !== id &&
        (u.email.toLowerCase() === nextEmail.toLowerCase() ||
          u.username.toLowerCase() === nextUsername.toLowerCase())
    );
    if (conflict) {
      return res.status(409).json({
        success: false,
        message: 'Another user already uses that email or username.',
      });
    }

    if (db) {
      await db.query(
        'UPDATE users SET full_name = ?, email = ?, username = ?, phone = ?, company_name = ? WHERE id = ?',
        [nextFullName, nextEmail, nextUsername, nextPhone || null, nextCompany || null, id]
      );

      // Synchronize kiosk assignments if kioskIds was passed
      if (Array.isArray(kioskIds)) {
        const cleanKioskIds = kioskIds.filter(Boolean);
        // Remove kiosks previously assigned to this buyer that are not in cleanKioskIds
        if (cleanKioskIds.length === 0) {
          await db.query('DELETE FROM kiosk_owners WHERE buyer_id = ?', [id]);
        } else {
          await db.query(
            'DELETE FROM kiosk_owners WHERE buyer_id = ? AND kiosk_id NOT IN (?)',
            [id, cleanKioskIds]
          );
          for (const kId of cleanKioskIds) {
            await db.query(
              `INSERT INTO kiosk_owners (kiosk_id, buyer_id, assigned_by, notes)
               VALUES (?, ?, ?, 'Distributed via buyer management')
               ON DUPLICATE KEY UPDATE buyer_id = VALUES(buyer_id), assigned_by = VALUES(assigned_by), assigned_at = NOW()`,
              [kId, id, req.user?.id || 'USR-000-SUPERADMIN']
            );
          }
        }
      }
    } else {
      target.full_name = nextFullName;
      target.email = nextEmail;
      target.username = nextUsername;
      target.phone = nextPhone || null;
      target.company_name = nextCompany || null;
      target.updated_at = new Date().toISOString();

      if (Array.isArray(kioskIds)) {
        const cleanKioskIds = kioskIds.filter(Boolean);
        // Remove kiosks previously assigned to this buyer that are not in cleanKioskIds
        memoryStore.kiosk_owners = memoryStore.kiosk_owners.filter(
          (ko) => ko.buyer_id !== id || cleanKioskIds.includes(ko.kiosk_id)
        );
        // Add or update
        for (const kId of cleanKioskIds) {
          const existing = memoryStore.kiosk_owners.find((ko) => ko.kiosk_id === kId);
          if (existing) {
            existing.buyer_id = id;
            existing.assigned_by = req.user?.id || 'USR-000-SUPERADMIN';
            existing.assigned_at = new Date().toISOString();
          } else {
            memoryStore.kiosk_owners.push({
              id: Date.now() + Math.floor(Math.random() * 1000),
              kiosk_id: kId,
              buyer_id: id,
              assigned_by: req.user?.id || 'USR-000-SUPERADMIN',
              notes: 'Distributed via buyer management',
              assigned_at: new Date().toISOString(),
            });
          }
        }
        saveMemoryStore();
      }
    }

    const refreshed = await fetchAllDataForAdmin();
    const updatedUser = refreshed.users.find((u) => u.id === id);

    res.json({
      success: true,
      message: 'Buyer information and kiosk distribution updated.',
      buyer: formatAdminBuyer(updatedUser, refreshed.owners, refreshed.kiosks),
    });
  } catch (err) {
    console.error('[Admin] Error updating buyer:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PATCH /api/admin/buyers/:id/status
 * Activate or deactivate buyer access.
 */
export async function updateAdminBuyerStatus(req, res) {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'isActive (boolean) is required.',
      });
    }

    const { db, users } = await fetchAllDataForAdmin();
    const target = users.find((u) => u.id === id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Buyer account not found.' });
    }

    if (target.role === 'superadmin') {
      return res.status(400).json({
        success: false,
        message: 'Cannot deactivate a Super Admin account.',
      });
    }

    const nextAccountStatus = !isActive
      ? 'deactivated'
      : target.password_hash
      ? 'active'
      : 'invited';

    if (db) {
      await db.query(
        'UPDATE users SET is_active = ?, account_status = ? WHERE id = ?',
        [isActive, nextAccountStatus, id]
      );
    } else {
      target.is_active = isActive ? 1 : 0;
      target.account_status = nextAccountStatus;
      target.updated_at = new Date().toISOString();
    }

    const refreshed = await fetchAllDataForAdmin();
    const updatedUser = refreshed.users.find((u) => u.id === id);

    res.json({
      success: true,
      message: isActive
        ? `Buyer account '${target.full_name}' has been activated.`
        : `Buyer account '${target.full_name}' has been deactivated.`,
      buyer: formatAdminBuyer(updatedUser, refreshed.owners, refreshed.kiosks),
    });
  } catch (err) {
    console.error('[Admin] Error toggling buyer status:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * DELETE /api/admin/buyers/:id
 * Permanently delete a buyer/owner account and release their email.
 * Cascades unassignment of any owned kiosks so kiosks become available.
 */
export async function deleteAdminBuyer(req, res) {
  try {
    const { id } = req.params;
    const { db, users } = await fetchAllDataForAdmin();
    const target = users.find((u) => u.id === id);

    if (!target) {
      return res.status(404).json({ success: false, message: 'Buyer account not found.' });
    }

    if (target.role === 'superadmin') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete a Super Admin account.',
      });
    }

    // Clean up rate limits if any
    emailRateLimits.delete(id);

    if (db) {
      // 1. Delete kiosk assignments for this buyer
      await db.query('DELETE FROM kiosk_owners WHERE buyer_id = ?', [id]);
      // 2. Delete any push notification tokens
      try {
        await db.query('DELETE FROM push_tokens WHERE user_id = ?', [id]);
      } catch (_) {}
      // 3. Delete the user record
      await db.query('DELETE FROM users WHERE id = ?', [id]);
    } else {
      // Memory store / store.json fallback
      memoryStore.users = memoryStore.users.filter((u) => u.id !== id);
      memoryStore.kiosk_owners = memoryStore.kiosk_owners.filter((o) => o.buyer_id !== id);
      if (Array.isArray(memoryStore.tokens)) {
        memoryStore.tokens = memoryStore.tokens.filter((t) => t.user_id !== id);
      }
      saveMemoryStore();
    }

    console.log(
      `[Admin] Deleted buyer '${target.full_name}' (${target.email}, ID: ${id}). Email is now released for re-invitation.`
    );

    res.json({
      success: true,
      message: `Buyer account '${target.full_name}' (${target.email}) was deleted successfully. The email has been released and can be re-invited.`,
      deletedId: id,
      deletedEmail: target.email,
    });
  } catch (err) {
    console.error('[Admin] Error deleting buyer:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

const emailRateLimits = new Map();

/**
 * POST /api/admin/buyers/:id/invite
 * Initiate or resend account invitation / password setup link for a buyer.
 */
export async function generateBuyerInvite(req, res) {
  try {
    const { id } = req.params;
    const { db, users, kiosks, owners } = await fetchAllDataForAdmin();
    const target = users.find((u) => u.id === id);

    if (!target) {
      return res.status(404).json({ success: false, message: 'Buyer account not found.' });
    }

    const isAlreadyDone = Boolean(target.password_hash || target.account_status === 'active');
    if (isAlreadyDone) {
      return res.status(400).json({
        success: false,
        message: `Account setup for ${target.full_name} is already completed.`,
        isSetupComplete: true,
        setupStatus: 'done',
      });
    }

    // Rate Limiting Cooldown: prevent spamming victim inboxes or SMTP server
    const lastSent = emailRateLimits.get(id);
    const now = Date.now();
    const COOLDOWN_SECONDS = 30;
    if (lastSent && now - lastSent < COOLDOWN_SECONDS * 1000) {
      const remainingSeconds = Math.ceil((COOLDOWN_SECONDS * 1000 - (now - lastSent)) / 1000);
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        message: `An invitation was recently sent. Please wait ${remainingSeconds}s before resending.`,
      });
    }
    emailRateLimits.set(id, now);

    const rawInviteToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashInviteToken(rawInviteToken);
    const expiresAtDate = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const nextStatus = 'invited';

    if (db) {
      await db.query(
        'UPDATE users SET invite_token_hash = ?, invite_expires_at = ?, is_active = TRUE, account_status = ? WHERE id = ?',
        [tokenHash, expiresAtDate, nextStatus, id]
      );
    } else {
      target.invite_token_hash = tokenHash;
      target.invite_expires_at = expiresAtDate.toISOString();
      target.is_active = 1;
      target.account_status = nextStatus;
      target.updated_at = new Date().toISOString();
    }

    const refreshed = await fetchAllDataForAdmin();
    const updatedUser = refreshed.users.find((u) => u.id === id);

    const frontendBase = getFrontendBaseUrl(req);
    const invitationPath = `/setup-account?token=${rawInviteToken}`;
    const fullSetupUrl = `${frontendBase}${invitationPath}`;

    // Find assigned kiosks to include in email
    const buyerAssignments = refreshed.owners.filter((o) => o.buyer_id === id);
    const firstAssignedKiosk = buyerAssignments.length > 0
      ? refreshed.kiosks.find((k) => k.id === buyerAssignments[0].kiosk_id)
      : null;

    const emailResult = await sendBuyerInvitationEmail({
      to: target.email,
      fullName: target.full_name,
      username: target.username,
      setupUrl: fullSetupUrl,
      dedicatedKiosk: firstAssignedKiosk,
      expiresAt: expiresAtDate.toISOString(),
    });

    res.json({
      success: true,
      message: emailResult.sent
        ? `Invitation email successfully resent to ${target.email}.`
        : `Generated a new password setup invitation link for ${target.full_name}.`,
      buyer: formatAdminBuyer(updatedUser, refreshed.owners, refreshed.kiosks),
      emailResult,
      invitation: {
        token: rawInviteToken,
        setupPath: invitationPath,
        setupUrl: fullSetupUrl,
        expiresAt: expiresAtDate.toISOString(),
      },
    });
  } catch (err) {
    console.error('[Admin] Error generating buyer invite:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * GET /api/admin/assignments
 */
export async function getAdminAssignments(req, res) {
  try {
    const { users, kiosks, owners, machineStatuses } = await fetchAllDataForAdmin();

    const formattedAssignments = owners.map((o) => {
      const k = kiosks.find((item) => item.id === o.kiosk_id);
      const b = users.find((item) => item.id === o.buyer_id);
      const assignedByUser = users.find((item) => item.id === o.assigned_by);

      return {
        id: o.id,
        kioskId: o.kiosk_id,
        kioskName: k?.name || o.kiosk_id,
        kioskCity: k?.city || '',
        kioskAddress: k?.address || k?.location || '',
        kioskStatus: k?.status || 'offline',
        buyerId: o.buyer_id,
        buyerName: b?.full_name || o.buyer_id,
        buyerEmail: b?.email || '',
        buyerCompany: b?.company_name || '',
        buyerIsActive: Boolean(b?.is_active ?? 1),
        assignedBy: assignedByUser?.full_name || 'Super Admin',
        notes: o.notes || '',
        assignedAt: o.assigned_at,
      };
    });

    const unassignedKiosks = kiosks
      .filter((k) => !owners.some((o) => o.kiosk_id === k.id))
      .map((k) => formatAdminKiosk(k, owners, users, machineStatuses));

    res.json({
      success: true,
      count: formattedAssignments.length,
      assignments: formattedAssignments,
      unassignedKiosks,
    });
  } catch (err) {
    console.error('[Admin] Error fetching assignments:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * POST /api/admin/assignments
 * Assign one or multiple kiosks to a buyer.
 * Enforces ownership rules to prevent conflicting assignments unless allowTransfer === true.
 */
export async function assignKiosksToBuyer(req, res) {
  try {
    const {
      buyerId,
      kioskId,
      kioskIds,
      allowTransfer = false,
      notes = '',
    } = req.body;

    const targetKioskIds = Array.isArray(kioskIds)
      ? kioskIds.filter(Boolean)
      : kioskId
      ? [kioskId]
      : [];

    if (!buyerId || targetKioskIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'buyerId and at least one kioskId are required.',
      });
    }

    const { db, users, kiosks, owners } = await fetchAllDataForAdmin();

    const buyer = users.find(
      (u) => u.id === buyerId && (u.role === 'buyer' || u.role === 'owner')
    );
    if (!buyer) {
      return res.status(404).json({
        success: false,
        message: 'Target buyer account not found.',
      });
    }

    // Validate every kiosk and check for conflicting ownership
    const conflicts = [];
    for (const kId of targetKioskIds) {
      const k = kiosks.find((item) => item.id === kId);
      if (!k) {
        return res.status(404).json({
          success: false,
          message: `Kiosk '${kId}' not found.`,
        });
      }

      const existingOwner = owners.find((o) => o.kiosk_id === kId);
      if (existingOwner && existingOwner.buyer_id !== buyerId) {
        const currentOwnerUser = users.find((u) => u.id === existingOwner.buyer_id);
        conflicts.push({
          kioskId: kId,
          kioskName: k.name,
          currentBuyerId: existingOwner.buyer_id,
          currentBuyerName: currentOwnerUser?.full_name || existingOwner.buyer_id,
        });
      }
    }

    if (conflicts.length > 0 && !allowTransfer) {
      return res.status(409).json({
        success: false,
        code: 'CONFLICTING_ASSIGNMENT',
        message: `Cannot assign ${conflicts.map((c) => c.kioskId).join(', ')} because ${
          conflicts.length === 1 ? 'it is' : 'they are'
        } already assigned to another buyer (${conflicts
          .map((c) => c.currentBuyerName)
          .join(', ')}). Confirm ownership transfer to reassign.`,
        conflicts,
      });
    }

    const cleanNotes = String(notes || 'Assigned by Super Admin').trim();

    if (db) {
      for (const kId of targetKioskIds) {
        await db.query(
          `INSERT INTO kiosk_owners (kiosk_id, buyer_id, assigned_by, notes)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE buyer_id = VALUES(buyer_id), assigned_by = VALUES(assigned_by), notes = VALUES(notes), assigned_at = NOW()`,
          [kId, buyerId, req.user.id, cleanNotes]
        );
      }
    } else {
      const nowIso = new Date().toISOString();
      for (const kId of targetKioskIds) {
        const idx = memoryStore.kiosk_owners.findIndex((o) => o.kiosk_id === kId);
        if (idx >= 0) {
          memoryStore.kiosk_owners[idx].buyer_id = buyerId;
          memoryStore.kiosk_owners[idx].assigned_by = req.user.id;
          memoryStore.kiosk_owners[idx].notes = cleanNotes;
          memoryStore.kiosk_owners[idx].assigned_at = nowIso;
        } else {
          memoryStore.kiosk_owners.push({
            id: Date.now() + Math.floor(Math.random() * 1000),
            kiosk_id: kId,
            buyer_id: buyerId,
            assigned_by: req.user.id,
            notes: cleanNotes,
            assigned_at: nowIso,
          });
        }
      }
    }

    const refreshed = await fetchAllDataForAdmin();
    const updatedBuyer = refreshed.users.find((u) => u.id === buyerId);

    res.json({
      success: true,
      message: `Assigned ${targetKioskIds.length} kiosk(s) to ${buyer.full_name}.`,
      buyer: formatAdminBuyer(updatedBuyer, refreshed.owners, refreshed.kiosks),
    });
  } catch (err) {
    console.error('[Admin] Error assigning kiosks:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * DELETE /api/admin/assignments/:kioskId
 * Remove kiosk ownership assignment.
 */
export async function removeKioskAssignment(req, res) {
  try {
    const { kioskId } = req.params;
    const db = await getDbConnection();

    if (db) {
      const [existing] = await db.query(
        'SELECT * FROM kiosk_owners WHERE kiosk_id = ? LIMIT 1',
        [kioskId]
      );
      if (existing.length === 0) {
        return res.status(404).json({
          success: false,
          message: `No active buyer assignment found for kiosk '${kioskId}'.`,
        });
      }
      await db.query('DELETE FROM kiosk_owners WHERE kiosk_id = ?', [kioskId]);
    } else {
      const idx = memoryStore.kiosk_owners.findIndex((o) => o.kiosk_id === kioskId);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          message: `No active buyer assignment found for kiosk '${kioskId}'.`,
        });
      }
      memoryStore.kiosk_owners.splice(idx, 1);
      saveMemoryStore();
    }

    res.json({
      success: true,
      message: `Kiosk '${kioskId}' has been unassigned.`,
    });
  } catch (err) {
    console.error('[Admin] Error removing assignment:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

// ============================================================================
// Customer Inquiries & Order Requests
// ============================================================================
export async function getInquiries(req, res) {
  try {
    const list = Array.isArray(memoryStore.inquiries) ? memoryStore.inquiries : [];
    res.json({
      success: true,
      count: list.length,
      inquiries: list,
    });
  } catch (err) {
    console.error('[Admin] Error fetching inquiries:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function updateInquiryStatus(req, res) {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body;

    const validStatuses = ['pending', 'contacted', 'completed', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Valid values: ${validStatuses.join(', ')}`,
      });
    }

    if (!Array.isArray(memoryStore.inquiries)) {
      memoryStore.inquiries = [];
    }

    const item = memoryStore.inquiries.find((i) => i.id === id);
    if (!item) {
      return res.status(404).json({ success: false, message: 'Inquiry not found.' });
    }

    item.status = status;
    if (adminNotes !== undefined) item.adminNotes = adminNotes;
    item.updatedAt = new Date().toISOString();
    saveMemoryStore();

    res.json({
      success: true,
      message: `Inquiry status updated to ${status}.`,
      inquiry: item,
    });
  } catch (err) {
    console.error('[Admin] Error updating inquiry:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function deleteInquiry(req, res) {
  try {
    const { id } = req.params;
    if (!Array.isArray(memoryStore.inquiries)) {
      memoryStore.inquiries = [];
    }

    const idx = memoryStore.inquiries.findIndex((i) => i.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Inquiry not found.' });
    }

    memoryStore.inquiries.splice(idx, 1);
    saveMemoryStore();

    res.json({
      success: true,
      message: 'Inquiry deleted successfully.',
    });
  } catch (err) {
    console.error('[Admin] Error deleting inquiry:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PATCH /api/admin/kiosks/:id/parts-health
 * Body: { partsHealth: { [partKey]: percent } | [{ key, healthPercent }] } or { partKey, healthPercent }.
 * Lets the Super Admin refill tanks or simulate part wear during demos; broadcasts machine:status.
 */
export async function updateAdminKioskPartsHealth(req, res) {
  try {
    const kioskId = req.params.id;
    const body = req.body || {};
    const incoming = parsePartsHealth(
      body.partsHealth ?? (body.partKey ? { [body.partKey]: body.healthPercent } : null)
    );
    if (Object.keys(incoming).length === 0) {
      return res.status(400).json({
        success: false,
        message: `Provide partsHealth with at least one of: ${HARDWARE_PART_KEYS.join(', ')}.`,
      });
    }

    const { kiosks, machineStatuses } = await fetchAllDataForAdmin();
    const kiosk = kiosks.find((k) => k.id === kioskId);
    if (!kiosk) {
      return res.status(404).json({ success: false, message: 'Kiosk not found.' });
    }
    const ms = machineStatuses.find((m) => m.kiosk_id === kioskId) || null;
    const previousMap = resolvePartsHealthMap(kiosk, ms);
    const partsMap = { ...previousMap, ...incoming };

    const state = {
      status: ms?.status || kiosk.status || 'online',
      doorLocked: Boolean(ms?.door_locked ?? kiosk.door_locked),
      waterLevelPercent: partsMap.disinfectantReservoir,
      soapLevelPercent: partsMap.deodorizerReservoir,
      currentOrderId: ms?.current_order_id ?? kiosk.current_order_id ?? null,
      currentActivity: ms?.current_activity || kiosk.current_activity || 'Idle',
      errorCode: ms?.error_code ?? null,
      partsMap,
      touchHeartbeat: false,
    };
    await persistMachineState(kioskId, state);

    const ownerIds = await getKioskOwnerIds(kioskId);
    const payload = buildMachinePayload(kioskId, state);
    broadcastMachineStatus({ ...payload, name: kiosk.name }, ownerIds);
    emitHealthAlerts(kioskId, previousMap, partsMap, ownerIds);

    const fresh = await fetchAllDataForAdmin();
    const updated = fresh.kiosks.find((k) => k.id === kioskId);
    res.json({
      success: true,
      message: `Updated ${Object.keys(incoming).length} part reading(s) on ${kioskId}.`,
      kiosk: formatAdminKiosk(updated, fresh.owners, fresh.users, fresh.machineStatuses),
      overallHealthPercent: computeOverallHealth(payload.partsHealth),
    });
  } catch (err) {
    console.error('[Admin] Error updating kiosk parts health:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------------
// Super Admin account management (Web Admin portal logins)
// ---------------------------------------------------------------------------

const SUPERADMIN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPERADMIN_MIN_PASSWORD = 6;

function cleanNamePart(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
}

/** full_name is always rebuilt from the parts so the JWT, header and older screens keep working. */
function buildFullName(firstName, middleName, lastName) {
  return [firstName, middleName, lastName]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' ');
}

function sanitizeUsername(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 50);
}

/** Older accounts only have full_name: split it so the edit form still has something to show. */
function splitLegacyFullName(fullName) {
  const words = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (words.length === 1) return { firstName: words[0], middleName: '', lastName: '' };
  return { firstName: words.slice(0, -1).join(' '), middleName: '', lastName: words[words.length - 1] };
}

function formatSuperAdmin(u) {
  const hasParts = Boolean(u.first_name || u.last_name);
  const legacy = hasParts ? null : splitLegacyFullName(u.full_name);
  const isActive = Boolean(Number(u.is_active ?? 1)) && u.account_status !== 'deactivated';
  return {
    id: u.id,
    firstName: hasParts ? u.first_name || '' : legacy.firstName,
    middleName: hasParts ? u.middle_name || '' : legacy.middleName,
    lastName: hasParts ? u.last_name || '' : legacy.lastName,
    fullName: u.full_name || '',
    username: u.username,
    email: u.email,
    phone: u.phone || '',
    isActive,
    accountStatus: isActive ? 'active' : 'deactivated',
    createdAt: u.created_at || null,
    updatedAt: u.updated_at || u.created_at || null,
  };
}

/** All user rows (with password hashes) plus the db handle, for uniqueness checks and guards. */
async function loadUsersForSuperAdminOps() {
  const db = await getDbConnection();
  if (db) {
    const [rows] = await db.query(
      `SELECT id, username, email, password_hash, full_name, first_name, middle_name, last_name, phone,
              role, is_active, account_status, created_at, updated_at
       FROM users ORDER BY created_at ASC`
    );
    return { db, users: rows };
  }
  return { db: null, users: memoryStore.users };
}

function isActiveSuperAdmin(u) {
  return u.role === 'superadmin' && Boolean(Number(u.is_active ?? 1)) && u.account_status !== 'deactivated';
}

function findIdentityConflict(users, { email, username }, ignoreId = null) {
  return users.find(
    (u) =>
      u.id !== ignoreId &&
      ((email && String(u.email || '').toLowerCase() === email) ||
        (username && String(u.username || '').toLowerCase() === username))
  );
}

/** Username from the email (or name) when the Super Admin leaves it blank, made unique. */
function generateUniqueUsername(users, email, firstName, lastName) {
  const base =
    sanitizeUsername(String(email).split('@')[0]) ||
    sanitizeUsername(`${firstName}.${lastName}`) ||
    'superadmin';
  const taken = new Set(users.map((u) => String(u.username || '').toLowerCase()));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}${Date.now().toString().slice(-5)}`;
}

function identityConflictMessage(conflict, email, username) {
  const field =
    String(conflict.email || '').toLowerCase() === email ? `email '${email}'` : `username '${username}'`;
  return `An account with ${field} already exists.`;
}

/**
 * GET /api/admin/superadmins
 */
export async function getAdminSuperAdmins(req, res) {
  try {
    const { users } = await loadUsersForSuperAdminOps();
    const superAdmins = users.filter((u) => u.role === 'superadmin').map(formatSuperAdmin);
    res.json({ success: true, count: superAdmins.length, superAdmins });
  } catch (err) {
    console.error('[Admin] Error listing super admins:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * POST /api/admin/superadmins
 */
export async function createAdminSuperAdmin(req, res) {
  try {
    const firstName = cleanNamePart(req.body.firstName);
    const middleName = cleanNamePart(req.body.middleName);
    const lastName = cleanNamePart(req.body.lastName);
    const email = String(req.body.email ?? '').trim().toLowerCase();
    const phone = String(req.body.phone ?? '').trim().slice(0, 30);
    const password = String(req.body.password ?? '');

    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'First name, last name, email address and password are required.',
      });
    }
    if (!SUPERADMIN_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (password.length < SUPERADMIN_MIN_PASSWORD) {
      return res.status(400).json({
        success: false,
        message: `Password must be at least ${SUPERADMIN_MIN_PASSWORD} characters.`,
      });
    }

    const { db, users } = await loadUsersForSuperAdminOps();

    let username = sanitizeUsername(req.body.username);
    if (String(req.body.username ?? '').trim() && !username) {
      return res.status(400).json({
        success: false,
        message: 'Username can only contain letters, numbers, dots, dashes and underscores.',
      });
    }
    if (!username) username = generateUniqueUsername(users, email, firstName, lastName);

    const conflict = findIdentityConflict(users, { email, username });
    if (conflict) {
      return res.status(409).json({ success: false, message: identityConflictMessage(conflict, email, username) });
    }

    const id = `USR-SA-${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 90)}`;
    const fullName = buildFullName(firstName, middleName, lastName);
    const passwordHash = await bcrypt.hash(password, 10);

    if (db) {
      await db.query(
        `INSERT INTO users
         (id, username, email, password_hash, full_name, first_name, middle_name, last_name, phone,
          company_name, role, is_active, account_status, onboarding_completed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'KixCleen Systems HQ', 'superadmin', 1, 'active', 1)`,
        [id, username, email, passwordHash, fullName, firstName, middleName || null, lastName, phone || null]
      );
    } else {
      const nowIso = new Date().toISOString();
      memoryStore.users.push({
        id,
        username,
        email,
        password_hash: passwordHash,
        full_name: fullName,
        first_name: firstName,
        middle_name: middleName || null,
        last_name: lastName,
        phone: phone || null,
        company_name: 'KixCleen Systems HQ',
        role: 'superadmin',
        is_active: 1,
        account_status: 'active',
        invite_token_hash: null,
        invite_expires_at: null,
        onboarding_completed: 1,
        created_at: nowIso,
        updated_at: nowIso,
      });
      saveMemoryStore();
    }

    const { users: refreshed } = await loadUsersForSuperAdminOps();
    res.status(201).json({
      success: true,
      message: `Super Admin account created for ${fullName}.`,
      superAdmin: formatSuperAdmin(refreshed.find((u) => u.id === id)),
    });
  } catch (err) {
    console.error('[Admin] Error creating super admin:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PUT /api/admin/superadmins/:id
 */
export async function updateAdminSuperAdmin(req, res) {
  try {
    const { id } = req.params;
    const { db, users } = await loadUsersForSuperAdminOps();
    const target = users.find((u) => u.id === id && u.role === 'superadmin');
    if (!target) {
      return res.status(404).json({ success: false, message: 'Super Admin account not found.' });
    }

    const current = formatSuperAdmin(target);
    const pick = (key, fallback) => (req.body[key] !== undefined ? req.body[key] : fallback);

    let firstName = cleanNamePart(pick('firstName', current.firstName));
    let middleName = cleanNamePart(pick('middleName', current.middleName));
    let lastName = cleanNamePart(pick('lastName', current.lastName));
    // A plain fullName (older clients) is split when no name parts were sent.
    if (req.body.fullName && req.body.firstName === undefined && req.body.lastName === undefined) {
      ({ firstName, middleName, lastName } = splitLegacyFullName(req.body.fullName));
    }
    const email = String(pick('email', target.email) ?? '').trim().toLowerCase();
    const username = sanitizeUsername(pick('username', target.username));
    const phone = String(pick('phone', target.phone || '') ?? '').trim().slice(0, 30);
    const password = req.body.password ? String(req.body.password) : '';

    if (!firstName || !lastName) {
      return res.status(400).json({ success: false, message: 'First name and last name are required.' });
    }
    if (!SUPERADMIN_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (!username) {
      return res.status(400).json({
        success: false,
        message: 'Username can only contain letters, numbers, dots, dashes and underscores.',
      });
    }
    if (password && password.length < SUPERADMIN_MIN_PASSWORD) {
      return res.status(400).json({
        success: false,
        message: `Password must be at least ${SUPERADMIN_MIN_PASSWORD} characters.`,
      });
    }

    const conflict = findIdentityConflict(users, { email, username }, id);
    if (conflict) {
      return res.status(409).json({ success: false, message: identityConflictMessage(conflict, email, username) });
    }

    const fullName = buildFullName(firstName, middleName, lastName);
    const passwordHash = password ? await bcrypt.hash(password, 10) : null;

    if (db) {
      await db.query(
        `UPDATE users
         SET full_name = ?, first_name = ?, middle_name = ?, last_name = ?, email = ?, username = ?, phone = ?,
             password_hash = COALESCE(?, password_hash), updated_at = NOW()
         WHERE id = ?`,
        [fullName, firstName, middleName || null, lastName, email, username, phone || null, passwordHash, id]
      );
    } else {
      target.full_name = fullName;
      target.first_name = firstName;
      target.middle_name = middleName || null;
      target.last_name = lastName;
      target.email = email;
      target.username = username;
      target.phone = phone || null;
      if (passwordHash) target.password_hash = passwordHash;
      target.updated_at = new Date().toISOString();
      saveMemoryStore();
    }

    const { users: refreshed } = await loadUsersForSuperAdminOps();
    res.json({
      success: true,
      message: `Super Admin account '${fullName}' updated.${password ? ' Password changed.' : ''}`,
      superAdmin: formatSuperAdmin(refreshed.find((u) => u.id === id)),
    });
  } catch (err) {
    console.error('[Admin] Error updating super admin:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * PATCH /api/admin/superadmins/:id/status
 */
export async function updateAdminSuperAdminStatus(req, res) {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isActive (boolean) is required.' });
    }

    const { db, users } = await loadUsersForSuperAdminOps();
    const target = users.find((u) => u.id === id && u.role === 'superadmin');
    if (!target) {
      return res.status(404).json({ success: false, message: 'Super Admin account not found.' });
    }

    if (!isActive) {
      if (id === req.user.id) {
        return res.status(400).json({
          success: false,
          message: 'You cannot deactivate the account you are signed in with.',
        });
      }
      const activeCount = users.filter(isActiveSuperAdmin).length;
      if (isActiveSuperAdmin(target) && activeCount <= 1) {
        return res.status(400).json({
          success: false,
          message: 'At least one active Super Admin account is required.',
        });
      }
    }

    const nextStatus = isActive ? 'active' : 'deactivated';
    if (db) {
      await db.query('UPDATE users SET is_active = ?, account_status = ?, updated_at = NOW() WHERE id = ?', [
        isActive ? 1 : 0,
        nextStatus,
        id,
      ]);
    } else {
      target.is_active = isActive ? 1 : 0;
      target.account_status = nextStatus;
      target.updated_at = new Date().toISOString();
      saveMemoryStore();
    }

    const { users: refreshed } = await loadUsersForSuperAdminOps();
    res.json({
      success: true,
      message: `Super Admin account '${target.full_name}' has been ${isActive ? 'activated' : 'deactivated'}.`,
      superAdmin: formatSuperAdmin(refreshed.find((u) => u.id === id)),
    });
  } catch (err) {
    console.error('[Admin] Error toggling super admin status:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * DELETE /api/admin/superadmins/:id
 */
export async function deleteAdminSuperAdmin(req, res) {
  try {
    const { id } = req.params;
    const { db, users } = await loadUsersForSuperAdminOps();
    const target = users.find((u) => u.id === id && u.role === 'superadmin');
    if (!target) {
      return res.status(404).json({ success: false, message: 'Super Admin account not found.' });
    }
    if (id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete the account you are signed in with.',
      });
    }
    const activeCount = users.filter(isActiveSuperAdmin).length;
    if (isActiveSuperAdmin(target) && activeCount <= 1) {
      return res.status(400).json({
        success: false,
        message: 'At least one active Super Admin account is required.',
      });
    }

    if (db) {
      try {
        await db.query('DELETE FROM push_tokens WHERE user_id = ?', [id]);
      } catch (_) {}
      await db.query('DELETE FROM users WHERE id = ?', [id]);
    } else {
      memoryStore.users = memoryStore.users.filter((u) => u.id !== id);
      if (Array.isArray(memoryStore.tokens)) {
        memoryStore.tokens = memoryStore.tokens.filter((t) => t.user_id !== id);
      }
      saveMemoryStore();
    }

    res.json({
      success: true,
      message: `Super Admin account '${target.full_name}' (${target.email}) was deleted.`,
      deletedId: id,
    });
  } catch (err) {
    console.error('[Admin] Error deleting super admin:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}
