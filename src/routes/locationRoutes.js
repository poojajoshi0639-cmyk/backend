const express = require('express');
const { authenticateToken, requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const { listLocations, addLocation, removeLocation, searchLocations } = require('../controllers/locationController');

const router = express.Router();
router.get('/locations', authenticateToken, requireAdmin, listLocations);
router.post('/locations', authenticateToken, requireSuperAdmin, addLocation);
router.delete('/locations/:id', authenticateToken, requireSuperAdmin, removeLocation);
router.get('/locations/search', authenticateToken, requireSuperAdmin, searchLocations);

module.exports = router;
