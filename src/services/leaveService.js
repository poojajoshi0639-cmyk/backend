const { getDbPool } = require('../config/database');

const leaveTypes = {
  paid: { column: 'paid_days', label: 'Paid leave' },
  unpaid: { column: 'unpaid_days', label: 'Unpaid leave' },
  birthday: { column: 'birthday_days', label: 'Birthday leave' },
  paternity: { column: 'paternity_days', label: 'Paternity leave' },
  short: { column: 'short_leave', label: 'Short leave' }
};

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
    leaveType: row.leaveType,
    startDate: row.startDate,
    endDate: row.endDate,
    days: Number(row.days),
    reason: row.reason,
    status: row.status,
    reviewerReason: row.reviewerReason,
    requesterNotified: Boolean(row.requesterNotified),
    createdAt: row.createdAt,
    decidedAt: row.decidedAt
  };
}

const requestSelect = `SELECT r.id, r.requester_id AS requesterId, requester.name AS requesterName,
  r.requester_role AS requesterRole, r.reviewer_id AS reviewerId, reviewer.name AS reviewerName,
  r.leave_type AS leaveType, DATE_FORMAT(r.start_date, '%Y-%m-%d') AS startDate,
  DATE_FORMAT(r.end_date, '%Y-%m-%d') AS endDate, r.days, r.reason, r.status,
  r.reviewer_reason AS reviewerReason, r.requester_notified AS requesterNotified,
  r.created_at AS createdAt, r.decided_at AS decidedAt
  FROM leave_requests r
  INNER JOIN users requester ON requester.id = r.requester_id
  INNER JOIN users reviewer ON reviewer.id = r.reviewer_id`;

async function resolveReviewer(connection, actor) {
  if (actor.role === 'employee') {
    const [employees] = await connection.query(
      `SELECT u.location_id AS locationId, u.manager_admin_id AS managerAdminId,
        manager.role AS managerRole, manager.is_active AS managerActive,
        manager.location_id AS managerLocationId
       FROM users u LEFT JOIN users manager ON manager.id = u.manager_admin_id
       WHERE u.id = ? AND u.role = 'employee' AND u.is_active = TRUE`,
      [actor.id]
    );
    const employee = employees[0];
    if (!employee) throw new Error('Employee account not found.');
    if (employee.managerAdminId && employee.managerRole === 'admin' && employee.managerActive
      && Number(employee.managerLocationId) === Number(employee.locationId)) {
      return { id: employee.managerAdminId, locationId: employee.locationId };
    }
    const [admins] = await connection.query(
      "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND location_id = ? ORDER BY id LIMIT 1",
      [employee.locationId]
    );
    if (!admins[0]) throw new Error('No active admin is assigned to your location. Contact your superadmin.');
    return { id: admins[0].id, locationId: employee.locationId };
  }

  const [admins] = await connection.query(
    "SELECT id FROM users WHERE id = ? AND role = 'admin' AND is_active = TRUE",
    [actor.id]
  );
  if (!admins[0]) throw new Error('Admin account not found or inactive.');
  const [superadmins] = await connection.query(
    "SELECT id FROM users WHERE role = 'superadmin' AND is_active = TRUE ORDER BY id LIMIT 1"
  );
  if (!superadmins[0]) throw new Error('No active superadmin is available to review this request.');
  return { id: superadmins[0].id, locationId: null };
}

async function createRequest(actor, input = {}) {
  if (!actor || !['employee', 'admin'].includes(actor.role)) {
    throw new Error('Only employees and admins can submit leave requests.');
  }
  const leaveType = String(input.leaveType || '');
  if (!leaveTypes[leaveType]) throw new Error('Select a valid leave type.');
  if (!validDate(input.startDate) || !validDate(input.endDate) || input.startDate > input.endDate) {
    throw new Error('Select a valid leave date range.');
  }
  if (input.startDate.slice(0, 4) !== input.endDate.slice(0, 4)) {
    throw new Error('A leave request must be within one calendar year.');
  }
  const reason = String(input.reason || '').trim();
  if (reason.length < 5 || reason.length > 1000) throw new Error('Reason must be between 5 and 1000 characters.');

  const days = Math.floor((Date.parse(`${input.endDate}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86400000) + 1;
  const connection = await requirePool().getConnection();
  try {
    await connection.beginTransaction();
    const reviewer = await resolveReviewer(connection, actor);
    if (actor.role === 'employee') {
      const [entitlements] = await connection.query(
        `SELECT ${leaveTypes[leaveType].column} AS allowedDays FROM employee_leave_entitlements
         WHERE user_id = ? AND leave_year = ? FOR UPDATE`,
        [actor.id, Number(input.startDate.slice(0, 4))]
      );
      if (!entitlements[0]) throw new Error('No leave allocation exists for this year. Contact your admin.');
      const [usedRows] = await connection.query(
        `SELECT COALESCE(SUM(days), 0) AS usedDays FROM leave_requests
         WHERE requester_id = ? AND leave_type = ? AND YEAR(start_date) = ? AND status IN ('pending', 'approved')`,
        [actor.id, leaveType, Number(input.startDate.slice(0, 4))]
      );
      const remainingDays = Number(entitlements[0].allowedDays) - Number(usedRows[0].usedDays);
      if (days > remainingDays) {
        throw new Error(`This request is for ${days} days, but only ${Math.max(remainingDays, 0)} ${leaveTypes[leaveType].label.toLowerCase()} days remain.`);
      }
    }

    const id = makeId();
    await connection.query(
      `INSERT INTO leave_requests (id, requester_id, reviewer_id, requester_role, leave_type, start_date, end_date, days, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.id, reviewer.id, actor.role, leaveType, input.startDate, input.endDate, days, reason]
    );
    await connection.commit();
    const [created] = await requirePool().query(`${requestSelect} WHERE r.id = ?`, [id]);
    return created[0] ? mapRequest(created[0]) : null;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getMyRequests(actor) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `${requestSelect} WHERE r.requester_id = ? ORDER BY r.created_at DESC, r.id DESC`,
    [actor.id]
  );
  await pool.query("UPDATE leave_requests SET requester_notified = TRUE WHERE requester_id = ? AND status <> 'pending'", [actor.id]);
  return rows.map(mapRequest);
}

async function getInbox(actor) {
  if (!actor || !['admin', 'superadmin'].includes(actor.role)) throw new Error('Only admins can review leave requests.');
  const [rows] = await requirePool().query(
    `${requestSelect} WHERE r.reviewer_id = ? ORDER BY (r.status = 'pending') DESC, r.created_at DESC`,
    [actor.id]
  );
  return rows.map(mapRequest);
}

async function getHistory(actor) {
  const pool = requirePool();
  let historyFilter = 'r.requester_id = ?';
  let values = [actor.id];

  if (actor.role === 'admin') {
    historyFilter = `(r.requester_id = ? OR (r.requester_role = 'employee' AND requester.location_id = ?))`;
    values = [actor.id, actor.locationId];
  } else if (actor.role === 'superadmin') {
    historyFilter = '1 = 1';
    values = [];
  }

  const [rows] = await pool.query(
    `${requestSelect}
     WHERE ${historyFilter}
     ORDER BY r.created_at DESC, r.id DESC`,
    values
  );
  return rows.map(mapRequest);
}

async function getNotificationCounts(actor) {
  const [rows] = await requirePool().query(
    `SELECT
      (SELECT COUNT(*) FROM leave_requests WHERE requester_id = ? AND status <> 'pending' AND requester_notified = FALSE) AS requesterUnread,
      (SELECT COUNT(*) FROM leave_requests WHERE reviewer_id = ? AND status = 'pending') AS reviewPending`,
    [actor.id, actor.id]
  );
  return {
    requesterUnread: Number(rows[0].requesterUnread),
    reviewPending: Number(rows[0].reviewPending)
  };
}

async function decideRequest(requestId, actor, input = {}) {
  if (!actor || !['admin', 'superadmin'].includes(actor.role)) throw new Error('Only admins can review leave requests.');
  if (!['approved', 'rejected'].includes(input.decision)) throw new Error('Decision must be approved or rejected.');
  const reviewerReason = String(input.reviewerReason || '').trim();
  if (reviewerReason.length > 1000) throw new Error('Review note must be 1000 characters or fewer.');

  const pool = requirePool();
  const [result] = await pool.query(
    `UPDATE leave_requests SET status = ?, reviewer_reason = ?, requester_notified = FALSE, decided_at = NOW()
     WHERE id = ? AND reviewer_id = ? AND status = 'pending'
       AND ((requester_role = 'employee' AND ? = 'admin') OR (requester_role = 'admin' AND ? = 'superadmin'))
       AND EXISTS (SELECT 1 FROM users reviewer WHERE reviewer.id = ? AND reviewer.is_active = TRUE AND reviewer.role = ?)`,
    [input.decision, reviewerReason || null, requestId, actor.id, actor.role, actor.role, actor.id, actor.role]
  );
  if (!result.affectedRows) throw new Error('This request is unavailable or has already been reviewed.');
  const [rows] = await pool.query(`${requestSelect} WHERE r.id = ?`, [requestId]);
  return rows[0] ? mapRequest(rows[0]) : null;
}

module.exports = { createRequest, getMyRequests, getInbox, getHistory, getNotificationCounts, decideRequest };
