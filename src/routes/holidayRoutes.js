const express = require('express');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { listPublicHolidays, addPublicHoliday, removePublicHoliday } = require('../controllers/holidayController');

const router = express.Router();
router.get('/public-holidays', authenticateToken, listPublicHolidays);
router.post('/public-holidays', authenticateToken, requireAdmin, addPublicHoliday);
router.delete('/public-holidays/:id', authenticateToken, requireAdmin, removePublicHoliday);

module.exports = router;