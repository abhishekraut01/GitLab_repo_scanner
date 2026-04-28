import { Router } from 'express';
import {
  handleStartScan,
  handleGetScans,
  handleGetScanById,
  handleGetScanReport,
} from '../controllers/scan.controller.js';

const router = Router();

router.post('/', handleStartScan);
router.get('/', handleGetScans);
router.get('/:id', handleGetScanById);
router.get('/:id/report', handleGetScanReport);

export default router;
