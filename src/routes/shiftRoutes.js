const express = require('express');
const { authenticateToken, requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const { listShifts, addShift, removeShift } = require('../controllers/shiftController');

const router = express.Router();
router.get('/shifts', authenticateToken, requireAdmin, listShifts);
router.post('/shifts', authenticateToken, requireSuperAdmin, addShift);
router.delete('/shifts/:id', authenticateToken, requireSuperAdmin, removeShift);

module.exports =router;
