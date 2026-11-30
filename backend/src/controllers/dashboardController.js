import {
  getDbConnection,
  memoryStore,
  normalizeShoeType,
  normalizeServiceName,
  normalizeServices,
  getAuthorizedKioskIdsForUser,
} from '../config/db.js';
import { buildKioskHealthFields } from '../config/hardwareParts.js';

export async function getDashboardStats(req, res) {
  try {
    const { kioskId } = req.query;
    const authorizedKioskIds = await getAuthorizedKioskIdsForUser(req.user);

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

    let allTransactions = [];
    let kiosks = [];

    if (db) {
      const [txRows] = await db.query('SELECT * FROM transactions ORDER BY created_at DESC');
      allTransactions = txRows;

      const [kioskRows] = await db.query('SELECT * FROM kiosks ORDER BY name ASC');
      kiosks = kioskRows;
    } else {
      allTransactions = [...memoryStore.transactions];
      kiosks = [...memoryStore.kiosks];
    }

    // Scope kiosks and transactions to buyer's assigned kiosks
    let allOwnerKiosks = [...kiosks];
    if (authorizedKioskIds !== null) {
      allOwnerKiosks = allOwnerKiosks.filter((k) => authorizedKioskIds.includes(k.id));
      allTransactions = allTransactions.filter((t) => authorizedKioskIds.includes(t.kiosk_id));
    }

    let scopedKiosks = [...allOwnerKiosks];
    if (kioskId) {
      scopedKiosks = scopedKiosks.filter((k) => k.id === String(kioskId));
      allTransactions = allTransactions.filter((t) => t.kiosk_id === String(kioskId));
    }

    // Compare by the server's local calendar day (not UTC) so "today" matches the owner's clock
    const localDayKey = (date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const todayStr = localDayKey(new Date());

    // Today's transactions
    const todayTransactions = allTransactions.filter((t) => {
      const createdDate = localDayKey(new Date(t.created_at));
      return createdDate === todayStr;
    });

    const isPaid = (status) => status === 'paid' || status === 'completed';

    const todayPaidTransactions = todayTransactions.filter((t) => isPaid(t.payment_status));
    const todayRevenue = todayPaidTransactions.reduce((acc, t) => acc + Number(t.total_amount || 0), 0);

    // All-time totals
    const paidTransactions = allTransactions.filter((t) => isPaid(t.payment_status));
    const pendingTransactions = allTransactions.filter((t) => t.payment_status === 'pending');
    const failedTransactions = allTransactions.filter((t) => t.payment_status === 'failed');
    const allTimeRevenue = paidTransactions.reduce((acc, t) => acc + Number(t.total_amount || 0), 0);

    const completedCleaning = allTransactions.filter((t) => t.cleaning_status === 'completed').length;
    const activeCleaning = allTransactions.filter((t) => t.cleaning_status === 'in_progress').length;

    // Build kiosk name lookup across all owner kiosks
    const kioskNameMap = {};
    for (const k of allOwnerKiosks) {
      kioskNameMap[k.id] = k.name;
    }

    // Recent transactions — include kioskName for fleet badge display
    const recentTransactions = allTransactions.slice(0, 6).map((t) => ({
      id: t.id,
      orderId: t.order_id,
      kioskId: t.kiosk_id,
      kioskName: kioskNameMap[t.kiosk_id] || t.kiosk_id,
      shoeType: normalizeShoeType(t.shoe_type),
      serviceName: normalizeServiceName(t.service_name, t.service_tier, t.services),
      services: normalizeServices(t.services, t.service_tier, t.service_name),
      totalAmount: Number(t.total_amount),
      paymentMethod: t.payment_method,
      paymentStatus: t.payment_status,
      cleaningStatus: t.cleaning_status,
      createdAt: t.created_at,
    }));

    // Primary kiosk state for selected view (or fleet fallback)
    const primaryKiosk = scopedKiosks[0] || allOwnerKiosks[0] || null;

    const activities = allTransactions.slice(0, 10).map((t) => {
      const matchedKiosk = allOwnerKiosks.find((k) => k.id === t.kiosk_id);
      return {
        id: `act-${t.id}`,
        type:
          t.payment_status === 'cancelled'
            ? 'order_cancelled'
            : t.cleaning_status === 'completed'
              ? 'cleaning_completed'
              : 'payment_received',
        title:
          t.payment_status === 'cancelled'
            ? `Order Cancelled: Order #${t.order_id}`
            : t.cleaning_status === 'completed'
              ? `Cycle Completed: Order #${t.order_id}`
              : `Payment Received (₱${Number(t.total_amount).toFixed(2)}) via ${
                  t.payment_method === 'cash' ? 'COIN SLOT' : String(t.payment_method || '').toUpperCase()
                }`,
        time: t.completed_at || t.created_at,
        kioskName: matchedKiosk?.name || t.kiosk_id,
      };
    });

    // Fleet health summary across all owner's kiosks
    const fleetOnline = allOwnerKiosks.filter((k) => k.status === 'online').length;
    const fleetBusy = allOwnerKiosks.filter((k) => k.status === 'busy').length;
    const fleetMaintenance = allOwnerKiosks.filter((k) => k.status === 'maintenance').length;
    const fleetOffline = allOwnerKiosks.filter((k) => k.status === 'offline').length;

    // Fleet kiosk summaries — always return ALL owner's kiosks so switcher dropdown never disappears
    const ownedKiosks = allOwnerKiosks.map((k) => ({
      id: k.id,
      name: k.name,
      location: k.location || k.address || '',
      city: k.city || '',
      status: k.status || 'online',
      waterLevelPercent: k.water_level_pct ?? 100,
      soapLevelPercent: k.soap_level_pct ?? 100,
      disinfectantLevelPercent: k.water_level_pct ?? 100,
      deodorizerLevelPercent: k.soap_level_pct ?? 100,
      overallHealthPercent: buildKioskHealthFields(k).overallHealthPercent,
      doorLocked: Boolean(k.door_locked),
      currentActivity: k.current_activity || 'Idle',
    }));

    res.json({
      success: true,
      stats: {
        todayRevenue,
        todayTransactionsCount: todayTransactions.length,
        todayPaidCount: todayPaidTransactions.length,
        allTimeRevenue,
        totalTransactionsCount: allTransactions.length,
        successfulPaymentsCount: paidTransactions.length,
        pendingPaymentsCount: pendingTransactions.length,
        failedPaymentsCount: failedTransactions.length,
        completedCleansCount: completedCleaning,
        activeCleansCount: activeCleaning,
        assignedKiosksCount: allOwnerKiosks.length,
        primaryKioskId: primaryKiosk ? primaryKiosk.id : null,
        primaryKioskName: primaryKiosk ? primaryKiosk.name : 'No Kiosk Assigned',
        machineStatus: primaryKiosk ? primaryKiosk.status : 'offline',
        machineActivity: primaryKiosk ? primaryKiosk.current_activity : 'No assigned kiosk',
        doorLocked: primaryKiosk ? Boolean(primaryKiosk.door_locked) : false,
        waterLevelPercent: primaryKiosk ? primaryKiosk.water_level_pct : 0,
        soapLevelPercent: primaryKiosk ? primaryKiosk.soap_level_pct : 0,
        disinfectantLevelPercent: primaryKiosk ? primaryKiosk.water_level_pct : 0,
        deodorizerLevelPercent: primaryKiosk ? primaryKiosk.soap_level_pct : 0,
        overallHealthPercent: primaryKiosk ? buildKioskHealthFields(primaryKiosk).overallHealthPercent : 0,
        lastHeartbeat: primaryKiosk ? primaryKiosk.last_heartbeat : null,
        recentTransactions,
        activities: activities.slice(0, 6),
        // Multi-kiosk fleet data
        ownedKiosks,
        fleetHealth: {
          online: fleetOnline,
          busy: fleetBusy,
          maintenance: fleetMaintenance,
          offline: fleetOffline,
          total: allOwnerKiosks.length,
        },
      },
    });
  } catch (err) {
    console.error('[Dashboard] Error fetching stats:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}
