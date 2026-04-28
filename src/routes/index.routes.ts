import { Router } from 'express';
import scanRoutes from './scan.routes.js';

const router = Router();

router.use('/scans', scanRoutes);

export default router;