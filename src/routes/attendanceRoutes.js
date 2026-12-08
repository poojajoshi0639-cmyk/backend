const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const {
  getAttendanceStatus,
  getEmployeeHistory,
  checkIn,
  checkOut,
  getAdminLogs,
  employeeSelfReport
} = require('../controllers/attendanceController');

const router = express.Router();
router.get('/attendance/status/:userId', authenticateToken, getAttendanceStatus);
router.get('/attendance/history/:userId', authenticateToken, getEmployeeHistory);
router.get('/attendance/report/:userId', authenticateToken, employeeSelfReport);
router.post('/attendance/checkin', authenticateToken, checkIn);
router.post('/attendance/checkout', authenticateToken, checkOut);
router.get('/admin/logs', authenticateToken, getAdminLogs);

module.exports = router;
