const express = require('express');
const authRoutes = require('./authRoutes');
const attendanceRoutes = require('./attendanceRoutes');
const userRoutes = require('./userRoutes');
const locationRoutes = require('./locationRoutes');
const shiftRoutes = require('./shiftRoutes');
const regularizationRoutes = require('./regularizationRoutes');
const leaveRoutes = require('./leaveRoutes');
const holidayRoutes = require('./holidayRoutes');

const router = express.Router();
router.use(authRoutes);
router.use(attendanceRoutes);
router.use(userRoutes);
router.use(locationRoutes);
router.use(shiftRoutes);
router.use(regularizationRoutes);
router.use(leaveRoutes);
router.use(holidayRoutes);

module.exports = router;