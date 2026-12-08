const {
  getAttendanceRecords,
  getAttendanceHistory,
  getCurrentSession,
  createSession,
  completeSession,
  getEmployeeReport
} = require('../services/attendanceService');

async function getAttendanceStatus(req, res) {
  try {
    const { userId } = req.params;
    const selectedDate = req.query.date;
    return res.json(await getCurrentSession(userId, selectedDate));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load attendance status.' });
  }
}

async function getEmployeeHistory(req, res) {
  try {
    const { userId } = req.params;
    const canViewHistory = Number(userId) === Number(req.user.id)
      || ['admin', 'superadmin'].includes(req.user.role);
    if (!canViewHistory) {
      return res.status(403).json({ message: 'You can only view your own attendance history.' });
    }
    return res.json(await getAttendanceHistory(userId, req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load attendance history.' });
  }
}

async function checkIn(req, res) {
  try {
    const session = await createSession(req.user.id, new Date());
    return res.json({ message: 'Checked in successfully', data: session });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Check-in failed.' });
  }
}

async function checkOut(req, res) {
  try {
    const session = await completeSession(req.user.id, new Date());
    if (!session) {
      return res.status(400).json({ message: "You haven't checked in today!" });
    }
    return res.json({ message: 'Checked out successfully', data: session });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Check-out failed.' });
  }
}

async function getAdminLogs(req, res) {
  try {
    const { date, locationId, role } = req.query;
    return res.json(await getAttendanceRecords(date, null, req.user, locationId, role));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load attendance logs.' });
  }
}

async function employeeReport(req, res) {
  const { id } = req.params;
  const { startDate, endDate } = req.query;
  try {
    const report = await getEmployeeReport(id, startDate, endDate, req.user);
    if (!report) return res.status(404).json({ message: 'Employee not found' });
    return res.json(report);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
}

async function adminReport(req, res) {
  if (req.user.role !== 'superadmin') {
    return res.status(403).json({ message: 'Only a superadmin can view admin attendance reports.' });
  }
  const { id } = req.params;
  const { startDate, endDate } = req.query;
  try {
    const report = await getEmployeeReport(id, startDate, endDate, req.user, 'admin');
    if (!report) return res.status(404).json({ message: 'Admin not found' });
    return res.json(report);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
}

async function employeeSelfReport(req, res) {
  const { userId } = req.params;
  if (Number(userId) !== Number(req.user.id)) {
    return res.status(403).json({ message: 'You can only view your own attendance report.' });
  }
  const { startDate, endDate } = req.query;
  try {
    const report = await getEmployeeReport(userId, startDate, endDate, req.user);
    return res.json(report);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
}

module.exports = {
  getAttendanceStatus,
  getEmployeeHistory,
  checkIn,
  checkOut,
  getAdminLogs,
  employeeReport,
  adminReport,
  employeeSelfReport
};
