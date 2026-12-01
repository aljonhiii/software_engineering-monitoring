import {
  getDbConnection,
  memoryStore,
  normalizeShoeType,
  normalizeServices,
  normalizeAddons,
  getAuthorizedKioskIdsForUser,
} from '../config/db.js';

export async function getSalesReports(req, res) {
  try {
    const { period = 'week', kioskId } = req.query; // 'day', 'week', 'month'
    const authorizedKioskIds = await getAuthorizedKioskIdsForUser(req.user);

    if (
      kioskId &&
      authorizedKioskIds !== null &&
      !authorizedKioskIds.includes(String(kioskId))
    ) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied. You are not authorized to access sales reports for this kiosk.',
      });
    }

    const db = await getDbConnection();
    let allTransactions = [];

    if (db) {
      const [rows] = await db.query(
        "SELECT * FROM transactions WHERE payment_status IN ('paid', 'completed') ORDER BY created_at ASC"
      );
      allTransactions = rows;
    } else {
      allTransactions = memoryStore.transactions.filter(
        (t) => t.payment_status === 'paid' || t.payment_status === 'completed'
      );
    }

    if (authorizedKioskIds !== null) {
      allTransactions = allTransactions.filter((t) => authorizedKioskIds.includes(t.kiosk_id));
    }
    if (kioskId) {
      allTransactions = allTransactions.filter((t) => t.kiosk_id === String(kioskId));
    }

    // 1. Chart series data (past 7 days by default)
    const daysMap = {};
    const daysCount = period === 'month' ? 30 : period === 'day' ? 1 : 7;
    // Use the server's local calendar day (not UTC) so early-morning orders land on the right day
    const localDayKey = (date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = localDayKey(d);
      daysMap[key] = {
        label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' }),
        revenue: 0,
        orders: 0,
      };
    }

    allTransactions.forEach((t) => {
      const dateKey = localDayKey(new Date(t.created_at));
      if (daysMap[dateKey]) {
        daysMap[dateKey].revenue += Number(t.total_amount);
        daysMap[dateKey].orders += 1;
      }
    });

    const chartLabels = Object.values(daysMap).map((d) => d.label);
    const chartData = Object.values(daysMap).map((d) => d.revenue);
    const chartOrders = Object.values(daysMap).map((d) => d.orders);

    // 2. Shoe type breakdown (4 approved types + any custom Web Admin types)
    const shoeTypeStats = {};
    [...(memoryStore.shoe_types || [])]
      .filter((st) => Boolean(st.is_active ?? 1))
      .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
      .forEach((st) => {
        shoeTypeStats[st.name] = 0;
      });
    allTransactions.forEach((t) => {
      const type = normalizeShoeType(t.shoe_type);
      shoeTypeStats[type] = (shoeTypeStats[type] || 0) + 1;
    });

    // 3. Service breakdown: one entry per order combination, plus per-service and add-on counts
    const serviceStats = {
      'Brush Cleaning': 0,
      'Sanitizing & Deodorizing': 0,
      'Brush Cleaning + Sanitizing & Deodorizing': 0,
    };
    const cleaningLaneStats = { 'Brush Cleaning': 0, 'Sanitizing & Deodorizing': 0 };
    const addonStats = { Dryer: 0 };
    allTransactions.forEach((t) => {
      const services = normalizeServices(t.services, t.service_tier, t.service_name);
      const combo = services.map((sv) => sv.name).join(' + ');
      serviceStats[combo] = (serviceStats[combo] || 0) + 1;
      services.forEach((sv) => {
        cleaningLaneStats[sv.name] = (cleaningLaneStats[sv.name] || 0) + 1;
      });
      if (normalizeAddons(t.addons).length > 0) addonStats.Dryer += 1;
    });

    // 4. Key totals
    const totalRevenue = allTransactions.reduce((acc, t) => acc + Number(t.total_amount), 0);
    const totalOrders = allTransactions.length;
    const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    res.json({
      success: true,
      period,
      summary: {
        totalRevenue,
        totalOrders,
        averageOrderValue: Math.round(averageOrderValue * 100) / 100,
      },
      chart: {
        labels: chartLabels,
        datasets: [{ data: chartData }],
        orders: chartOrders,
      },
      breakdowns: {
        byShoeType: shoeTypeStats,
        byService: serviceStats,
        byCleaningLane: cleaningLaneStats,
        byAddon: addonStats,
      },
    });
  } catch (err) {
    console.error('[Sales] Error generating sales reports:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}
