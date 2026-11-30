import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import os from 'os';
import dotenv from 'dotenv';

import { getDbConnection } from './config/db.js';
import { initSocket } from './services/socket.js';

import authRoutes from './routes/auth.routes.js';
import publicRoutes from './routes/public.routes.js';
import adminRoutes from './routes/admin.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import transactionsRoutes from './routes/transactions.routes.js';
import paymentsRoutes from './routes/payments.routes.js';
import salesRoutes from './routes/sales.routes.js';
import machineRoutes from './routes/machine.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import launcherRoutes from './routes/launcher.routes.js';

dotenv.config();

const app = express();
const server = http.createServer(app);

// Node closes idle keep-alive connections after 5s by default, while mobile HTTP
// clients keep them pooled for minutes. A request sent on such a stale connection
// hangs until the app's timeout fires, so keep idle connections open longer here.
server.keepAliveTimeout = 310 * 1000;
server.headersTimeout = 320 * 1000;

// Socket.IO with permissive CORS for mobile / web / local development
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
});

// Initialize Socket.IO singleton
initSocket(io);

const PORT = process.env.PORT || 3000;

// Security configuration
app.disable('x-powered-by');

// Security HTTP headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Middleware
app.use(cors());
// 5mb so the Web Admin can upload shoe type images as data URLs
app.use(express.json({ limit: '5mb' }));

// API Routes
app.use('/api/public', publicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/transactions', transactionsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/machine', machineRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/launcher', launcherRoutes);

// Top-level launcher shortcut
app.get('/launcher', (req, res) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(302, `/api/launcher/kiosk${query}`);
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'kixcleen-central-management-backend',
    time: new Date().toISOString(),
  });
});

// Helper for local network IP addresses
function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

// Start Server
async function startServer() {
  await getDbConnection();

  server.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIpAddresses();
    console.log('========================================================');
    console.log(`🚀 KixCleen Central Backend API running on port ${PORT}`);
    console.log('--------------------------------------------------------');
    console.log(`📍 Localhost:     http://localhost:${PORT}`);
    ips.forEach((ip) => {
      console.log(`📱 Local Network: http://${ip}:${PORT}`);
    });
    console.log('--------------------------------------------------------');
    console.log('🌍 Public API:    /api/public/kiosks');
    console.log('🛡️  Super Admin:   /api/admin/* (Role: superadmin)');
    console.log('📱 Buyer App API: /api/dashboard, /api/machine, /api/transactions');
    console.log('⚡ Socket.IO:     Real-time event broadcasting active');
    console.log('========================================================');
  });
}

startServer();
