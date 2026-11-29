import express from 'express';
import {
  getPublicKiosks,
  getPublicKioskById,
  createInquiry,
} from '../controllers/publicController.js';
import { getPublicShoeTypes } from '../controllers/shoeTypesController.js';

const router = express.Router();

// Public Kiosk Locator endpoints (Unauthenticated, strictly sanitized)
router.get('/kiosks', getPublicKiosks);
router.get('/kiosks/:id', getPublicKioskById);

// Active shoe types for the Customer Kiosk and the landing page
router.get('/shoe-types', getPublicShoeTypes);

// Public Order / Contact Inquiries (No auth required)
router.post('/inquiries', createInquiry);

export default router;
