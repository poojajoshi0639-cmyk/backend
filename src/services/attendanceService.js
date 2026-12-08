const { getDbPool } = require('../config/database');
const { getUsers, getUserById } = require('./userService');
const {
  today,
  localDateKey,
  isSundayDate,
  timeString,
  checkoutDeadline,
  elapsedSeconds,
  formatWorkingHours,
  summarizeSessions
} = require('../utils/time');

function requirePool() {
  const pool = getDbPool();
  if (!pool) throw new Error('Database is unavailable. Start MySQL and try again.');
  return pool;
}

function mapAttendanceRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    position: row.position,
    locationId: row.locationId,
    locationName: row.locationName,
    shiftStartTime: row.shiftStartTime,
    shiftEndTime: row.shiftEndTime,
    date: row.date,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    rawCheckIn: row.rawCheckIn,
    rawCheckOut: row.rawCheckOut,
    statusOverride: row.statusOverride,
    status: row.status,
    workingSeconds: row.rawCheckOut ? elapsedSeconds(row.rawCheckIn, row.rawCheckOut) : 0,
    workingHours: row.rawCheckOut
      ? formatWorkingHours(elapsedSeconds(row.rawCheckIn, row.rawCheckOut))
      : row.checkOut
        ? formatWorkingHours(Number(row.workingSeconds) || 0)
        : null
  };
}

async function getApprovedLeave(userId, dateKey) {
  if (!userId || !dateKey) return null;
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT leave_type AS leaveType FROM leave_requests
     WHERE requester_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? LIMIT 1`,
    [userId, dateKey, dateKey]
  );
  return rows[0]?.leaveType || null;
}

async function getPublicHoliday(dateKey) {
  if (!dateKey) return null;
  const pool = requirePool();
  const [rows] = await pool.query(
    'SELECT name FROM public_holidays WHERE holiday_date = ? ORDER BY name LIMIT 1',
    [dateKey]
  );
  return rows[0]?.name || null;
}

function applyCheckoutDeadline(summary, rows, now = new Date(), attendanceDate = rows[0]?.date, leaveType = null, holidayName = null) {
  const active = rows.find((row) => row.rawCheckIn && !row.checkOut);
  const deadline = active && checkoutDeadline(active.date, active.shiftStartTime, active.shiftEndTime);
  const checkoutMissed = Boolean(deadline && now > deadline);
  const currentSummary = checkoutMissed
    ? {
      ...summary,
      activeSessionStartedAt: null,
      workingSeconds: elapsedSeconds(active.rawCheckIn, deadline),
      workingHours: formatWorkingHours(elapsedSeconds(active.rawCheckIn, deadline))
    }
    : summary;
  const hasCheckIn = rows.some((row) => row.rawCheckIn || row.checkIn);
  const arrivalStatus = hasCheckIn
    ? rows.some((row) => row.status === 'Late') ? 'Late' : 'On time'
    : null;
  const override = [...rows].reverse().find((row) => ['Present', 'Late', 'Absent'].includes(row.statusOverride))?.statusOverride;
  const leaveLabels = { paid: 'Paid leave', unpaid: 'Unpaid leave', birthday: 'Birthday leave', paternity: 'Paternity leave' };
  const attendanceStatus = holidayName
    ? holidayName
    : isSundayDate(attendanceDate)
      ? 'Weekly off'
      : hasCheckIn
        ? (override || (checkoutMissed ? 'Absent' : 'Present'))
        : (leaveType ? leaveLabels[leaveType] || 'Leave' : (override || 'Absent'));
  return {
    ...currentSummary,
    arrivalStatus,
    attendanceStatus,
    status: attendanceStatus
  };
}

async function getAttendanceRows(userId, selectedDate, actor) {
  const pool = requirePool();
  const values = [];
  let filters = 'WHERE 1 = 1';
  if (userId) {
    filters += ' AND a.user_id = ?';
    values.push(userId);
  }
  if (selectedDate) {
    filters += ' AND a.date = ?';
    values.push(selectedDate);
  }
  if (actor && actor.role !== 'superadmin' && actor.locationId) {
    filters += ' AND u.location_id = ?';
    values.push(actor.locationId);
  }

  const [rows] = await pool.query(
    `SELECT a.id, u.id AS userId, u.name, u.position, u.location_id AS locationId, l.name AS locationName,
      COALESCE(a.shift_start_time, s.start_time, '10:00:00') AS shiftStartTime,
      COALESCE(a.shift_end_time, s.end_time, '18:00:00') AS shiftEndTime,
      DATE_FORMAT(a.date, '%Y-%m-%d') AS date,
      a.check_in AS checkIn, a.check_out AS checkOut,
      a.raw_check_in AS rawCheckIn, a.raw_check_out AS rawCheckOut,
      a.status_override AS statusOverride,
      a.working_seconds AS workingSeconds, a.working_hours AS workingHours,
      COALESCE(a.status, 'Absent') AS status
      FROM attendance a
      INNER JOIN users u ON u.id = a.user_id
      LEFT JOIN locations l ON l.id = COALESCE(a.location_id, u.location_id)
      LEFT JOIN shifts s ON s.id = u.shift_id
      ${filters}
      ORDER BY a.date DESC, a.id ASC`,
    values
  );
  return rows.map(mapAttendanceRow);
}

async function getCurrentSession(userId, selectedDate) {
  if (selectedDate) {
    const rows = await getAttendanceRows(userId, selectedDate);
    const leaveType = await getApprovedLeave(userId, selectedDate);
    const holidayName = await getPublicHoliday(selectedDate);
    return { ...applyCheckoutDeadline(summarizeSessions(rows), rows, new Date(), selectedDate, leaveType, holidayName), date: selectedDate };
  }

  const currentDate = today();
  let rows = await getAttendanceRows(userId, currentDate);
  if (!rows.some((row) => row.rawCheckIn && !row.checkOut)) {
    const previousDate = new Date(`${currentDate}T00:00:00`);
    previousDate.setDate(previousDate.getDate() - 1);
    const previousRows = await getAttendanceRows(userId, localDateKey(previousDate));
    const previousActive = previousRows.find((row) => row.rawCheckIn && !row.checkOut);
    const deadline = previousActive && checkoutDeadline(previousActive.date, previousActive.shiftStartTime, previousActive.shiftEndTime);
    if (deadline && new Date() <= deadline) {
      rows = previousRows;
      return { ...applyCheckoutDeadline(summarizeSessions(rows), rows, new Date(), localDateKey(previousDate)), date: localDateKey(previousDate) };
    }
  }
  const leaveType = await getApprovedLeave(userId, currentDate);
  const holidayName = await getPublicHoliday(currentDate);
  return { ...applyCheckoutDeadline(summarizeSessions(rows), rows, new Date(), currentDate, leaveType, holidayName), date: currentDate };
}

async function getAttendanceRecords(date, userId, actor, requestedLocationId, requestedRole = 'employee') {
  const selectedDate = date || today();
  const targetRole = actor?.role === 'superadmin' && requestedRole === 'admin' ? 'admin' : 'employee';
  const employees = (await getUsers(actor, requestedLocationId)).filter((entry) => entry.role === targetRole);
  const rows = await getAttendanceRows(userId, selectedDate, actor);
  const byUser = new Map();
  rows.forEach((row) => {
    const key = String(row.userId);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(row);
  });

  const targets = userId
    ? employees.filter((employee) => Number(employee.id) === Number(userId))
    : employees;

  return Promise.all(targets.map(async (employee) => {
    const sessions = byUser.get(String(employee.id)) || [];
    const leaveType = await getApprovedLeave(employee.id, selectedDate);
    const holidayName = await getPublicHoliday(selectedDate);
    const summary = applyCheckoutDeadline(summarizeSessions(sessions), sessions, new Date(), selectedDate, leaveType, holidayName);
    const recordedSessions = sessions.filter((session) => session.rawCheckIn || session.checkIn || session.checkOut);
    return {
      id: sessions[0]?.id || employee.id,
      userId: employee.id,
      role: employee.role,
      name: employee.name,
      position: employee.position,
      locationId: employee.locationId,
      locationName: employee.locationName,
      shiftName: employee.shiftName,
      shiftStartTime: sessions[0]?.shiftStartTime || employee.shiftStartTime,
      shiftEndTime: sessions[0]?.shiftEndTime || employee.shiftEndTime,
      date: selectedDate,
      checkIn: summary.checkIn,
      checkOut: summary.checkOut,
      arrivalStatus: summary.arrivalStatus,
      attendanceStatus: summary.attendanceStatus,
      checkInCount: recordedSessions.filter((session) => session.rawCheckIn || session.checkIn).length,
      checkOutCount: recordedSessions.filter((session) => session.rawCheckOut || session.checkOut).length,
      sessions: recordedSessions.map((session) => ({
        id: session.id,
        checkIn: session.checkIn,
        checkOut: session.checkOut,
        shiftStartTime: session.shiftStartTime,
        shiftEndTime: session.shiftEndTime,
        workingHours: session.workingHours,
        arrivalStatus: session.status === 'Late' ? 'Late' : 'On time'
      })),
      workingHours: summary.workingHours,
      workingSeconds: summary.workingSeconds,
      status: summary.status || 'Absent',
      sessionCount: summary.sessionCount,
      activeSessionStartedAt: summary.activeSessionStartedAt
    };
  }));
}

async function getAttendanceHistory(userId, actor) {
  const rows = await getAttendanceRows(userId, null, actor);
  const byDate = new Map();
  rows.forEach((row) => {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  });

  const pool = requirePool();
  const [approvedLeaves] = await pool.query(
    `SELECT DATE_FORMAT(start_date, '%Y-%m-%d') AS startDate,
      DATE_FORMAT(end_date, '%Y-%m-%d') AS endDate, leave_type AS leaveType
     FROM leave_requests WHERE requester_id = ? AND status = 'approved' ORDER BY start_date`,
    [userId]
  );
  approvedLeaves.forEach((leave) => {
    const start = new Date(`${leave.startDate}T00:00:00`);
    const end = new Date(`${leave.endDate}T00:00:00`);
    for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
      const key = localDateKey(date);
      if (!byDate.has(key)) byDate.set(key, []);
    }
  });

  const entries = Array.from(byDate.entries()).sort((left, right) => right[0].localeCompare(left[0]));
  const employee = await getUserById(userId);
  return Promise.all(entries.map(async ([date, sessions]) => {
      const firstSession = sessions[0];
      const leaveType = await getApprovedLeave(userId, date);
      const holidayName = await getPublicHoliday(date);
      const summary = applyCheckoutDeadline(summarizeSessions(sessions), sessions, new Date(), date, leaveType, holidayName);
      const recordedSessions = sessions.filter((session) => session.rawCheckIn || session.checkIn || session.checkOut);
      return {
        id: firstSession?.id || `leave-${userId}-${date}`,
        userId,
        name: firstSession?.name || employee?.name,
        position: firstSession?.position || employee?.position,
        shiftName: firstSession?.shiftName || employee?.shiftName,
        shiftStartTime: firstSession?.shiftStartTime || employee?.shiftStartTime || '10:00:00',
        shiftEndTime: firstSession?.shiftEndTime || employee?.shiftEndTime || '18:00:00',
        date,
        checkIn: summary.checkIn,
        checkOut: summary.checkOut,
        arrivalStatus: summary.arrivalStatus,
        attendanceStatus: summary.attendanceStatus,
        checkInCount: recordedSessions.filter((session) => session.rawCheckIn || session.checkIn).length,
        checkOutCount: recordedSessions.filter((session) => session.rawCheckOut || session.checkOut).length,
        sessions: recordedSessions.map((session) => ({
          id: session.id,
          checkIn: session.checkIn,
          checkOut: session.checkOut,
          shiftStartTime: session.shiftStartTime,
          shiftEndTime: session.shiftEndTime,
          workingHours: session.workingHours,
          arrivalStatus: session.status === 'Late' ? 'Late' : 'On time'
        })),
        workingHours: summary.workingHours,
        workingSeconds: summary.workingSeconds,
        status: summary.status,
        sessionCount: summary.sessionCount
      };
    }));
}

async function createSession(userId, now = new Date()) {
  const pool = requirePool();
  const user = await getUserById(userId);
  if (!user) throw new Error('User not found.');

  const currentDate = today();
  const shiftStartTime = user.shiftStartTime || '10:00:00';
  const shiftEndTime = user.shiftEndTime || '18:00:00';
  const overnightShift = String(shiftEndTime).slice(0, 8) <= String(shiftStartTime).slice(0, 8);
  let attendanceDate = currentDate;
  if (overnightShift && now.toTimeString().slice(0, 8) < String(shiftEndTime).slice(0, 8)) {
    const previousDate = new Date(`${currentDate}T00:00:00`);
    previousDate.setDate(previousDate.getDate() - 1);
    attendanceDate = localDateKey(previousDate);
  }
  if (isSundayDate(attendanceDate)) {
    throw new Error('Sunday is a weekly off. Check-in is not allowed on this day.');
  }
  const holidayName = await getPublicHoliday(attendanceDate);
  if (holidayName) {
    throw new Error(`${holidayName} is a public holiday. Check-in is not allowed on this day.`);
  }

  const existing = await getCurrentSession(userId, attendanceDate);
  const [openSessions] = await pool.query(
    'SELECT id FROM attendance WHERE user_id = ? AND date = ? AND raw_check_in IS NOT NULL AND check_out IS NULL LIMIT 1',
    [userId, attendanceDate]
  );
  if (openSessions.length) return existing;

  const checkInDeadline = checkoutDeadline(attendanceDate, shiftStartTime, shiftEndTime);
  if (checkInDeadline && now > checkInDeadline) throw new Error('The check-in window has closed. Your attendance is marked absent.');

  const checkIn = timeString(now);
  const shiftStart = new Date(`${attendanceDate}T${String(shiftStartTime).slice(0, 8)}`);
  const status = now > shiftStart ? 'Late' : 'Present';

  await pool.query(
    `INSERT INTO attendance
      (id, user_id, location_id, date, check_in, status, raw_check_in, shift_start_time, shift_end_time, working_seconds)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [Date.now(), userId, user.locationId, attendanceDate, checkIn, status, now, shiftStartTime, shiftEndTime]
  );
  return getCurrentSession(userId, attendanceDate);
}

async function completeSession(userId, now = new Date()) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT a.id, a.raw_check_in AS rawCheckIn, DATE_FORMAT(a.date, '%Y-%m-%d') AS date,
      COALESCE(a.shift_start_time, s.start_time, '10:00:00') AS shiftStartTime,
      COALESCE(a.shift_end_time, s.end_time, '18:00:00') AS shiftEndTime
      FROM attendance a LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN shifts s ON s.id = u.shift_id
      WHERE a.user_id = ? AND a.raw_check_in IS NOT NULL AND a.check_out IS NULL ORDER BY a.date DESC, a.id DESC LIMIT 1`,
    [userId]
  );
  const activeRow = rows[0];
  if (!activeRow) return null;
  const deadline = checkoutDeadline(activeRow.date, activeRow.shiftStartTime, activeRow.shiftEndTime);
  if (deadline && now > deadline) throw new Error('The checkout window has closed. Your attendance is marked absent.');
  const workingSeconds = elapsedSeconds(activeRow.rawCheckIn, now);
  const workingHours = formatWorkingHours(workingSeconds);

  await pool.query(
    `UPDATE attendance SET check_out = ?, raw_check_out = ?, working_hours = ?, working_seconds = ?
      WHERE id = ?`,
    [timeString(now), now, workingHours, workingSeconds, activeRow.id]
  );
  return getCurrentSession(userId, activeRow.date);
}

async function getEmployeeReport(employeeId, startDate, endDate, actor, targetRole = 'employee') {
  const employees = await getUsers(actor, undefined, true);
  const allowedRole = actor?.role === 'superadmin' && targetRole === 'admin' ? 'admin' : 'employee';
  const employee = employees.find((entry) => Number(entry.id) === Number(employeeId) && entry.role === allowedRole);
  if (!employee) return null;

  const logs = [];
  if (startDate || endDate) {
    const from = new Date(`${startDate || endDate}T00:00:00`);
    const to = new Date(`${endDate || startDate}T00:00:00`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new Error('Invalid report date range');
    }
    for (const date = new Date(from); date <= to; date.setDate(date.getDate() + 1)) {
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      logs.push(...await getAttendanceRecords(key, employeeId, actor, undefined, allowedRole));
    }
  } else {
    logs.push(...await getAttendanceHistory(employeeId, actor));
  }

  const presentCount = logs.filter((log) => (log.attendanceStatus || log.status) === 'Present').length;
  const lateCount = logs.filter((log) => log.arrivalStatus === 'Late').length;
  const absentCount = logs.filter((log) => (log.attendanceStatus || log.status) === 'Absent').length;
  const totalHours = logs.reduce((sum, item) => sum + (Number(item.workingSeconds) || 0) / 3600, 0);
  const totalCheckIns = logs.reduce((sum, log) => sum + (Number(log.checkInCount) || 0), 0);
  const totalCheckOuts = logs.reduce((sum, log) => sum + (Number(log.checkOutCount) || 0), 0);

  return {
    employee,
    totalLogs: logs.length,
    presentCount,
    lateCount,
    absentCount,
    totalCheckIns,
    totalCheckOuts,
    totalHours: Number(totalHours.toFixed(2)),
    logs
  };
}

module.exports = {
  getAttendanceRecords,
  getCurrentSession,
  getAttendanceHistory,
  createSession,
  completeSession,
  getEmployeeReport
};