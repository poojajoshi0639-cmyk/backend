const { getDbPool } = require('../config/database');
const { formatWorkingHours, isSundayDate } = require('../utils/time');

function requirePool() {
  const pool = getDbPool();
  if (!pool) throw new Error('Database is unavailable. Start MySQL and try again.');
  return pool;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
}

function makeId() {
  return Number(`${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`);
}

function mapRequest(row) {
  return {
    id: row.id,
    requesterId: row.requesterId,
    requesterName: row.requesterName,
    requesterRole: row.requesterRole,
    reviewerId: row.reviewerId,
    reviewerName: row.reviewerName,
    shiftLabel: row.shiftLabel,
    shiftId: row.shiftId,
    shiftStartTime: row.shiftStartTime,
    shiftEndTime: row.shiftEndTime,
    date: row.date,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    requestedCheckIn: row.requestedCheckIn,
    requestedCheckOut: row.requestedCheckOut,
    finalStatus: row.finalStatus,
    reason: row.reason,
    attachmentName: row.attachmentName,
    hasAttachment: Boolean(row.attachmentName),
    status: row.status,
    reviewerReason: row.reviewerReason,
    requesterNotified: Boolean(row.requesterNotified),
    createdAt: row.createdAt,
    decidedAt: row.decidedAt
  };
}

const requestSelect = `SELECT r.id, r.requester_id AS requesterId, requester.name AS requesterName,
  r.requester_role AS requesterRole, r.reviewer_id AS reviewerId, reviewer.name AS reviewerName,
  r.shift_label AS shiftLabel, r.shift_id AS shiftId,
  TIME_FORMAT(r.shift_start_time, '%H:%i') AS shiftStartTime,
  TIME_FORMAT(r.shift_end_time, '%H:%i') AS shiftEndTime,
  DATE_FORMAT(r.attendance_date, '%Y-%m-%d') AS date,
  TIME_FORMAT(COALESCE(r.decision_check_in, r.requested_check_in), '%H:%i') AS checkIn,
  TIME_FORMAT(COALESCE(r.decision_check_out, r.requested_check_out), '%H:%i') AS checkOut,
  TIME_FORMAT(r.requested_check_in, '%H:%i') AS requestedCheckIn,
  TIME_FORMAT(r.requested_check_out, '%H:%i') AS requestedCheckOut,
  r.decision_status AS finalStatus,
  r.reason, r.attachment_name AS attachmentName, r.status,
  r.reviewer_reason AS reviewerReason, r.requester_notified AS requesterNotified,
  r.created_at AS createdAt, r.decided_at AS decidedAt
  FROM attendance_regularization_requests r
  INNER JOIN users requester ON requester.id = r.requester_id
  INNER JOIN users reviewer ON reviewer.id = r.reviewer_id`;

async function createRequest(actor, input) {
  if (!actor || !['employee', 'admin'].includes(actor.role)) {
    throw new Error('Only employees and admins can submit regularization requests.');
  }
  const { date, checkIn, checkOut, reason } = input || {};
  const cleanReason = String(reason || '').trim();
  if (!validDate(date) || !validTime(checkIn) || !validTime(checkOut)) {
    throw new Error('Select a valid date, check-in time, and check-out time.');
  }
  if (isSundayDate(date)) {
    throw new Error('Sunday is a weekly off. Attendance regularization is not allowed on this day.');
  }
  if (cleanReason.length < 5 || cleanReason.length > 1000) {
    throw new Error('Reason must be between 5 and 1000 characters.');
  }

  const attachment = input.attachment;
  if (attachment) {
    if (!attachment.name || !attachment.type || !attachment.data) throw new Error('Attachment is incomplete.');
    if (!/^(application\/(pdf|vnd\.ms-excel|msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet))|image\/(png|jpeg|jpg))$/i.test(attachment.type)) {
      throw new Error('Attachment must be a PDF, Excel, Word, or image file.');
    }
    if (typeof attachment.data !== 'string' || attachment.data.length > 7_000_000) {
      throw new Error('Attachment must be 5 MB or smaller.');
    }
  }

  const pool = requirePool();
  const [assignedShifts] = await pool.query(
    `SELECT s.id, s.name, TIME_FORMAT(s.start_time, '%H:%i') AS startTime,
      TIME_FORMAT(s.end_time, '%H:%i') AS endTime
     FROM users u INNER JOIN shifts s ON s.id = u.shift_id
     WHERE u.id = ? AND u.is_active = TRUE`,
    [actor.id]
  );
  const assignedShift = assignedShifts[0];
  if (!assignedShift) throw new Error('A superadmin-created shift must be assigned to your profile before submitting regularization.');

  let reviewerId;
  if (actor.role === 'employee') {
    const [employees] = await pool.query(
      `SELECT u.location_id AS locationId, u.manager_admin_id AS managerAdminId,
        manager.role AS managerRole, manager.is_active AS managerActive
       FROM users u LEFT JOIN users manager ON manager.id = u.manager_admin_id
       WHERE u.id = ? AND u.is_active = TRUE`,
      [actor.id]
    );
    const employee = employees[0];
    if (!employee) throw new Error('Employee account not found.');
    if (employee.managerAdminId && employee.managerRole === 'admin' && employee.managerActive) {
      reviewerId = employee.managerAdminId;
    } else {
      const [admins] = await pool.query(
        "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND location_id = ? ORDER BY id LIMIT 1",
        [employee.locationId]
      );
      reviewerId = admins[0]?.id;
    }
    if (!reviewerId) throw new Error('No active admin is assigned to your location. Contact your superadmin.');
  } else {
    const [superadmins] = await pool.query(
      "SELECT id FROM users WHERE role = 'superadmin' AND is_active = TRUE ORDER BY id LIMIT 1"
    );
    reviewerId = superadmins[0]?.id;
    if (!reviewerId) throw new Error('No active superadmin is available to review this request.');
  }

  const requestId = makeId();
  await pool.query(
    `INSERT INTO attendance_regularization_requests
      (id, requester_id, reviewer_id, requester_role, shift_id, shift_label, shift_start_time, shift_end_time, attendance_date,
       requested_check_in, requested_check_out, reason, attachment_name, attachment_type, attachment_data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
    [
      requestId, actor.id, reviewerId, actor.role, assignedShift.id, String(assignedShift.name).slice(0, 50),
      assignedShift.startTime, assignedShift.endTime, date, checkIn, checkOut, cleanReason,
      attachment?.name || null, attachment?.type || null, attachment?.data || null
    ]
  );

  const [created] = await pool.query(`${requestSelect} WHERE r.id = ?`, [requestId]);
  return created[0] ? mapRequest(created[0]) : null;
}

async function getMyRequests(actor) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `${requestSelect} WHERE r.requester_id = ? ORDER BY r.created_at DESC, r.id DESC`,
    [actor.id]
  );
  await pool.query(
    "UPDATE attendance_regularization_requests SET requester_notified = TRUE WHERE requester_id = ? AND status <> 'pending'",
    [actor.id]
  );
  return rows.map(mapRequest);
}

async function getInbox(actor) {
  if (!actor || !['admin', 'superadmin'].includes(actor.role)) {
    throw new Error('Only admins can review regularization requests.');
  }
  const pool = requirePool();
  const [rows] = await pool.query(
    `${requestSelect} WHERE r.reviewer_id = ? ORDER BY (r.status = 'pending') DESC, r.created_at DESC`,
    [actor.id]
  );
  return rows.map(mapRequest);
}

async function getNotificationCounts(actor) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM attendance_regularization_requests
       WHERE requester_id = ? AND status <> 'pending' AND requester_notified = FALSE) AS requesterUnread,
      (SELECT COUNT(*) FROM attendance_regularization_requests
       WHERE reviewer_id = ? AND status = 'pending') AS reviewPending`,
    [actor.id, actor.id]
  );
  return {
    requesterUnread: Number(rows[0]?.requesterUnread || 0),
    reviewPending: Number(rows[0]?.reviewPending || 0)
  };
}

async function getAttachment(requestId, actor) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT requester_id AS requesterId, reviewer_id AS reviewerId,
      attachment_name AS name, attachment_type AS type, attachment_data AS data
     FROM attendance_regularization_requests WHERE id = ?`,
    [requestId]
  );
  const request = rows[0];
  if (!request) return null;
  if (Number(request.requesterId) !== Number(actor.id) && Number(request.reviewerId) !== Number(actor.id)) {
    throw new Error('You cannot access this attachment.');
  }
  return request.name ? { name: request.name, type: request.type, data: request.data } : null;
}

function buildDateTime(date, time, nextDay = false) {
  const value = new Date(`${date}T${time}:00Z`);
  if (nextDay) value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 19).replace('T', ' ');
}

async function decideRequest(requestId, actor, decision, input = {}) {
  if (!actor || !['admin', 'superadmin'].includes(actor.role)) {
    throw new Error('Only admins can review regularization requests.');
  }
  if (!['accepted', 'rejected'].includes(decision)) throw new Error('Choose accept or reject.');
  const { checkIn, checkOut, attendanceStatus } = input || {};
  const cleanReviewerReason = String(input.reviewerReason || '').trim();
  if (cleanReviewerReason.length > 1000) throw new Error('Review note must be 1000 characters or less.');
  if (decision === 'accepted' && (!validTime(checkIn) || !validTime(checkOut) || !['Present', 'Late', 'Absent'].includes(attendanceStatus))) {
    throw new Error('Set valid check-in, check-out, and attendance status before accepting.');
  }

  const pool = requirePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT r.*, DATE_FORMAT(r.attendance_date, '%Y-%m-%d') AS attendanceDate,
        u.location_id AS locationId, u.shift_id AS shiftId,
        r.shift_start_time AS shiftStartTime, r.shift_end_time AS shiftEndTime
       FROM attendance_regularization_requests r
       INNER JOIN users u ON u.id = r.requester_id
       WHERE r.id = ? FOR UPDATE`,
      [requestId]
    );
    const request = rows[0];
    if (!request) throw new Error('Regularization request not found.');
    if (Number(request.reviewer_id) !== Number(actor.id)) throw new Error('This request is assigned to another reviewer.');
    if (request.status !== 'pending') throw new Error('This request has already been reviewed.');
    if (request.requester_role === 'employee' && actor.role !== 'admin') {
      throw new Error('Only the assigned branch admin can review employee requests.');
    }
    if (request.requester_role === 'admin' && actor.role !== 'superadmin') {
      throw new Error('Only a superadmin can review admin requests.');
    }
    if (decision === 'accepted' && isSundayDate(request.attendanceDate)) {
      throw new Error('Sunday is a weekly off. Attendance regularization cannot be approved for this day.');
    }

    if (decision === 'accepted') {
      const checkInTime = checkIn;
      const checkOutTime = checkOut;
      const checkOutNextDay = checkOutTime <= checkInTime;
      const start = new Date(`${request.attendanceDate}T${checkInTime}:00Z`);
      const end = new Date(`${request.attendanceDate}T${checkOutTime}:00Z`);
      if (checkOutNextDay) end.setUTCDate(end.getUTCDate() + 1);
      const workingSeconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
      const shiftStart = String(request.shiftStartTime || '10:00:00').slice(0, 8);
      const arrivalStatus = checkInTime > shiftStart.slice(0, 5) ? 'Late' : 'Present';
      const [userRows] = await connection.query('SELECT location_id FROM users WHERE id = ?', [request.requester_id]);
      const checkInSql = buildDateTime(request.attendanceDate, checkInTime);
      const checkOutSql = buildDateTime(request.attendanceDate, checkOutTime, checkOutNextDay);
      await connection.query('DELETE FROM attendance WHERE user_id = ? AND date = ?', [request.requester_id, request.attendanceDate]);
      const sessionId = makeId();
      await connection.query(
        `INSERT INTO attendance
          (id, user_id, location_id, date, check_in, check_out, working_hours, working_seconds,
           status, status_override, raw_check_in, raw_check_out, shift_start_time, shift_end_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sessionId, request.requester_id, userRows[0]?.location_id || null, request.attendanceDate,
          `${checkInTime}:00`, `${checkOutTime}:00`, formatWorkingHours(workingSeconds), workingSeconds,
          arrivalStatus, attendanceStatus, checkInSql, checkOutSql,
          request.shiftStartTime || '10:00:00', request.shiftEndTime || '18:00:00'
        ]
      );
    }

    await connection.query(
      `UPDATE attendance_regularization_requests
       SET status = ?, reviewer_reason = ?, decision_check_in = ?, decision_check_out = ?,
         decision_status = ?, requester_notified = FALSE, decided_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [decision, cleanReviewerReason || null, decision === 'accepted' ? checkIn : null,
        decision === 'accepted' ? checkOut : null, decision === 'accepted' ? attendanceStatus : null, requestId]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [updated] = await pool.query(`${requestSelect} WHERE r.id = ?`, [requestId]);
  return updated[0] ? mapRequest(updated[0]) : null;
}

async function markMyNotificationsSeen(actor) {
  const pool = requirePool();
  await pool.query(
    "UPDATE attendance_regularization_requests SET requester_notified = TRUE WHERE requester_id = ? AND status <> 'pending'",
    [actor.id]
  );
}

module.exports = {
  createRequest,
  getMyRequests,
  getInbox,
  getNotificationCounts,
  getAttachment,
  decideRequest,
  markMyNotificationsSeen
};
