import express from 'express';
import { verifyToken, requireRole } from '../middleware/auth.js';
import {
  getAdminOverview,
  getAdminKiosks,
  createAdminKiosk,
  updateAdminKiosk,
  updateAdminKioskStatus,
  getAdminBuyers,
  createAdminBuyer,
  updateAdminBuyer,
  updateAdminBuyerStatus,
  deleteAdminBuyer,
  generateBuyerInvite,
  getAdminAssignments,
  assignKiosksToBuyer,
  removeKioskAssignment,
  getInquiries,
  updateInquiryStatus,
  deleteInquiry,
  updateAdminKioskPartsHealth,
  getAdminSuperAdmins,
  createAdminSuperAdmin,
  updateAdminSuperAdmin,
  updateAdminSuperAdminStatus,
  deleteAdminSuperAdmin,
} from '../controllers/adminController.js';
import {
  getAdminShoeTypes,
  createAdminShoeType,
  updateAdminShoeType,
  toggleAdminShoeTypeStatus,
  deleteAdminShoeType,
} from '../controllers/shoeTypesController.js';

const router = express.Router();

// Protect all /api/admin routes: strictly Super Admin only
router.use(verifyToken, requireRole(['superadmin']));

// Overview
router.get('/overview', getAdminOverview);

// Kiosk Management
router.get('/kiosks', getAdminKiosks);
router.post('/kiosks', createAdminKiosk);
router.put('/kiosks/:id', updateAdminKiosk);
router.patch('/kiosks/:id/status', updateAdminKioskStatus);
router.patch('/kiosks/:id/parts-health', updateAdminKioskPartsHealth);

// Shoe Types (future hardware upgrades)
router.get('/shoe-types', getAdminShoeTypes);
router.post('/shoe-types', createAdminShoeType);
router.put('/shoe-types/:id', updateAdminShoeType);
router.patch('/shoe-types/:id/status', toggleAdminShoeTypeStatus);
router.delete('/shoe-types/:id', deleteAdminShoeType);

// Buyer Management
router.get('/buyers', getAdminBuyers);
router.post('/buyers', createAdminBuyer);
router.put('/buyers/:id', updateAdminBuyer);
router.patch('/buyers/:id/status', updateAdminBuyerStatus);
router.delete('/buyers/:id', deleteAdminBuyer);
router.post('/buyers/:id/invite', generateBuyerInvite);

// Super Admin accounts (Web Admin portal logins)
router.get('/superadmins', getAdminSuperAdmins);
router.post('/superadmins', createAdminSuperAdmin);
router.put('/superadmins/:id', updateAdminSuperAdmin);
router.patch('/superadmins/:id/status', updateAdminSuperAdminStatus);
router.delete('/superadmins/:id', deleteAdminSuperAdmin);

// Kiosk Ownership Assignment Management
router.get('/assignments', getAdminAssignments);
router.post('/assignments', assignKiosksToBuyer);
router.delete('/assignments/:kioskId', removeKioskAssignment);

// Customer Orders & Inquiries Management
router.get('/inquiries', getInquiries);
router.patch('/inquiries/:id', updateInquiryStatus);
router.delete('/inquiries/:id', deleteInquiry);

export default router;
