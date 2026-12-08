const express = require('express');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const {
  submitRegularization,
  getMyRegularizations,
  getRegularizationInbox,
  getRegularizationNotifications,
  getRegularizationAttachment,
  decideRegularization
} = require('../controllers/regularizationController');

const router = express.Router();
router.post('/attendance/regularization', authenticateToken, submitRegularization);
router.get('/attendance/regularization/mine', authenticateToken, getMyRegularizations);
router.get('/attendance/regularization/inbox', authenticateToken, requireAdmin, getRegularizationInbox);
router.get('/attendance/regularization/notifications', authenticateToken, getRegularizationNotifications);
router.get('/attendance/regularization/:id/attachment', authenticateToken, getRegularizationAttachment);
router.patch('/attendance/regularization/:id/decision', authenticateToken, requireAdmin, decideRegularization);

module.exports = router;
