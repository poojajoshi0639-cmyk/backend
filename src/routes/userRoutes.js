const express = require('express');
const { authenticateToken, requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const {
  getEmployees,
  addEmployee,
  updateEmployee,
  getDeletedUsers,
  removeEmployee,
  restoreUser,
  addAdmin,
  updateAdmin,
  removeAdmin,
  assignUser,
  updateProfile,
  addProfileDocument,
  getProfileDocuments,
  getProfileDocument
} = require('../controllers/userController');
const { employeeReport, adminReport } = require('../controllers/attendanceController');

const router = express.Router();
router.put('/profile', authenticateToken, updateProfile);
router.post('/profile/documents', authenticateToken, addProfileDocument);
router.get('/users/:id/documents', authenticateToken, getProfileDocuments);
router.get('/users/:id/documents/:documentId', authenticateToken, getProfileDocument);
router.get('/employees', authenticateToken, requireAdmin, getEmployees);
router.post('/employees', authenticateToken, requireAdmin, addEmployee);
router.put('/employees/:id', authenticateToken, requireAdmin, updateEmployee);
router.delete('/employees/:id', authenticateToken, requireAdmin, removeEmployee);
router.get('/users/deleted', authenticateToken, requireAdmin, getDeletedUsers);
router.patch('/users/:id/restore', authenticateToken, requireAdmin, restoreUser);
router.get('/employees/:id/report', authenticateToken, requireAdmin, employeeReport);
router.get('/admins/:id/report', authenticateToken, requireSuperAdmin, adminReport);
router.post('/admins', authenticateToken, requireAdmin, addAdmin);
router.put('/admins/:id', authenticateToken, requireSuperAdmin, updateAdmin);
router.delete('/admins/:id', authenticateToken, requireAdmin, removeAdmin);
router.put('/users/:id/assignment', authenticateToken, requireAdmin, assignUser);

module.exports = router;
