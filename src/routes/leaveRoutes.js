const express = require('express');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const {
  submitLeave,
  getMyLeaveRequests,
  getLeaveInbox,
  getLeaveHistory,
  getLeaveNotifications,
  decideLeave
} = require('../controllers/leaveController');

const router = express.Router();
router.post('/leave', authenticateToken, submitLeave);
router.get('/leave/mine', authenticateToken, getMyLeaveRequests);
router.get('/leave/inbox', authenticateToken, requireAdmin, getLeaveInbox);
router.get('/leave/history', authenticateToken, getLeaveHistory);
router.get('/leave/notifications', authenticateToken, getLeaveNotifications);
router.patch('/leave/:id/decision', authenticateToken, requireAdmin, decideLeave);

module.exports = router;