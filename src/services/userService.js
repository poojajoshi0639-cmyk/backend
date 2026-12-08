const { getDbPool } = require('../config/database');
const { hashPassword } = require('../utils/password');

const DEFAULT_LEAVE_ENTITLEMENTS = { paid: 12, unpaid: 0, birthday: 1, paternity: 15 };
const LEAVE_ENTITLEMENT_LABELS = { paid: 'Paid leave', unpaid: 'Unpaid leave', birthday: 'Birthday leave', paternity: 'Paternity leave' , short:'short leave'};

function requirePool() {
  const pool = getDbPool();
  if (!pool) throw new Error('Database is unavailable. Start MySQL and try again.');
  return pool;
}

function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    name: row.name,
    position: row.position,
    age: row.age,
    employeeCode: row.employee_code || row.employeeCode,
    locationId: row.location_id || row.locationId || null,
    locationName: row.location_name || row.locationName || null,
    shiftId: row.shift_id || row.shiftId || null,
    shiftName: row.shift_name || row.shiftName || null,
    shiftStartTime: row.shift_start_time || row.shiftStartTime || null,
    shiftEndTime: row.shift_end_time || row.shiftEndTime || null,
    adminId: row.manager_admin_id || row.adminId || null,
    adminName: row.admin_name || row.adminName || null,
    leaveYear: row.leave_year || null,
    leaveEntitlements: {
      paid: Number(row.leave_paid_days ?? DEFAULT_LEAVE_ENTITLEMENTS.paid),
      unpaid: Number(row.leave_unpaid_days ?? DEFAULT_LEAVE_ENTITLEMENTS.unpaid),
      birthday: Number(row.leave_birthday_days ?? DEFAULT_LEAVE_ENTITLEMENTS.birthday),
      paternity: Number(row.leave_paternity_days ?? DEFAULT_LEAVE_ENTITLEMENTS.paternity),
      short: Number (row.leave_short_days ?? DEFAULT_LEAVE_ENTITLEMENTS.short),
    }
  };
}

function normalizeLeaveEntitlements(value = {}) {
  const entitlements = {};
  for (const [type, defaultDays] of Object.entries(DEFAULT_LEAVE_ENTITLEMENTS)) {
    const days = value[type] === undefined || value[type] === '' ? defaultDays : Number(value[type]);
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      throw new Error(`${LEAVE_ENTITLEMENT_LABELS[type]} must be a whole number from 0 to 365.`);
    }
    entitlements[type] = days;
  }
  return entitlements; 
}

function resolveEffectiveLocationId(actor, requestedLocationId) {
  if (!actor) return requestedLocationId || null;
  if (actor.role === 'employee') return actor.locationId || requestedLocationId || null;
  if (actor.role === 'admin') return actor.locationId || null;
  return requestedLocationId || null;
}

async function getUsers(actor, requestedLocationId, includeInactive = false) {
  const pool = requirePool();
  const locationId = resolveEffectiveLocationId(actor, requestedLocationId);

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.role, u.name, u.position, u.age, u.employee_code,
      u.location_id, l.name AS location_name, u.shift_id, s.name AS shift_name,
      s.start_time AS shift_start_time, s.end_time AS shift_end_time,
      u.manager_admin_id, manager.name AS admin_name,
      leave_entitlements.leave_year, leave_entitlements.paid_days AS leave_paid_days,
      leave_entitlements.unpaid_days AS leave_unpaid_days, leave_entitlements.birthday_days AS leave_birthday_days,
      leave_entitlements.paternity_days AS leave_paternity_days
      FROM users u LEFT JOIN locations l ON l.id = u.location_id
      LEFT JOIN shifts s ON s.id = u.shift_id
      LEFT JOIN users manager ON manager.id = u.manager_admin_id
      LEFT JOIN employee_leave_entitlements leave_entitlements
        ON leave_entitlements.user_id = u.id AND leave_entitlements.leave_year = YEAR(CURDATE())
      WHERE ${includeInactive ? '1 = 1' : 'u.is_active = TRUE'}${locationId ? ' AND u.location_id = ?' : ''}
      ORDER BY u.id`,
    locationId ? [locationId] : []
  );
  return rows.map(mapUser);
}

async function getUserById(userId) {
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.role, u.name, u.position, u.age, u.employee_code,
      u.location_id, l.name AS location_name, u.shift_id, s.name AS shift_name,
      s.start_time AS shift_start_time, s.end_time AS shift_end_time,
      u.manager_admin_id, manager.name AS admin_name,
      leave_entitlements.leave_year, leave_entitlements.paid_days AS leave_paid_days,
      leave_entitlements.unpaid_days AS leave_unpaid_days, leave_entitlements.birthday_days AS leave_birthday_days,
      leave_entitlements.paternity_days AS leave_paternity_days
      FROM users u LEFT JOIN locations l ON l.id = u.location_id
      LEFT JOIN shifts s ON s.id = u.shift_id
      LEFT JOIN users manager ON manager.id = u.manager_admin_id
      LEFT JOIN employee_leave_entitlements leave_entitlements
        ON leave_entitlements.user_id = u.id AND leave_entitlements.leave_year = YEAR(CURDATE())
      WHERE u.id = ? AND u.is_active = TRUE`,
    [userId]
  );
  return rows[0] ? mapUser(rows[0]) : null;
}

async function updateOwnProfile(userId, profileData) {
  const pool = requirePool();
  const { name, position, username, age, employeeCode, password } = profileData;
  if (!name || !position || !username) throw new Error('Name, position, and username are required.');
  if (password !== undefined && password !== '' && String(password).length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const currentUser = await getUserById(userId);
  if (!currentUser) return null;

  const values = [name, position, username, age || null];
  let employeeCodeClause = '';
  if (currentUser.role === 'employee') {
    if (!employeeCode) throw new Error('Employee ID code is required.');
    employeeCodeClause = ', employee_code = ?';
    values.push(employeeCode);
  }
  let passwordClause = '';
  if (password) {
    passwordClause = ', password = ?';
    values.push(await hashPassword(password));
  }
  values.push(userId);

  try {
    await pool.query(
      `UPDATE users SET name = ?, position = ?, username = ?, age = ?${employeeCodeClause}${passwordClause}
       WHERE id = ? AND is_active = TRUE`,
      values
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new Error('Username or employee ID code already exists.');
    throw error;
  }

  return getUserById(userId);
}

function validateProfileDocument(document) {
  if (!document || !document.name || !document.type || typeof document.data !== 'string') {
    throw new Error('Choose a document to upload.');
  }
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(document.type.toLowerCase())) {
    throw new Error('Documents must be PDF, JPG, or PNG files.');
  }
  const dataPrefix = `data:${document.type};base64,`;
  if (!document.data.startsWith(dataPrefix) || document.data.length > 7_000_000) {
    throw new Error('Document must be valid and 5 MB or smaller.');
  }
}

async function canViewProfileDocuments(targetUserId, actor) {
  const pool = requirePool();
  const [rows] = await pool.query(
    'SELECT id, role, location_id AS locationId FROM users WHERE id = ? AND is_active = TRUE',
    [targetUserId]
  );
  const target = rows[0];
  if (!target) return false;
  if (Number(target.id) === Number(actor?.id) || actor?.role === 'superadmin') return true;
  return actor?.role === 'admin' && target.role === 'employee'
    && Number(target.locationId) === Number(actor.locationId);
}

async function addProfileDocument(userId, document) {
  validateProfileDocument(document);
  const pool = requirePool();
  const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  const name = String(document.name).slice(0, 255);
  await pool.query(
    'INSERT INTO profile_documents (id, user_id, name, type, data) VALUES (?, ?, ?, ?, ?)',
    [id, userId, name, document.type.toLowerCase(), document.data]
  );
  return { id, name, type: document.type.toLowerCase() };
}

async function getProfileDocuments(targetUserId, actor) {
  if (!await canViewProfileDocuments(targetUserId, actor)) {
    throw new Error('You cannot view documents for this profile.');
  }
  const pool = requirePool();
  const [rows] = await pool.query(
    `SELECT id, name, type, created_at AS createdAt
     FROM profile_documents WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
    [targetUserId]
  );
  return rows;
}

async function getProfileDocument(targetUserId, documentId, actor) {
  if (!await canViewProfileDocuments(targetUserId, actor)) {
    throw new Error('You cannot view documents for this profile.');
  }
  const pool = requirePool();
  const [rows] = await pool.query(
    'SELECT id, name, type, data FROM profile_documents WHERE id = ? AND user_id = ?',
    [documentId, targetUserId]
  );
  return rows[0] || null;
}

async function createUser(employeeData, role, actor) {
  const pool = requirePool();
  const { name, position, username, password, age, employeeCode } = employeeData;
  if (!name || !position || !username || !password) throw new Error('Name, position, username, and password are required.');
  if (role === 'employee' && !employeeCode) throw new Error('Employee ID code is required.');
  if (role === 'admin' && (!actor || actor.role !== 'superadmin')) throw new Error('Only a superadmin can create an admin.');

  const id = Date.now();
  const locationId = actor && actor.role !== 'superadmin'
    ? actor.locationId
    : (employeeData.locationId || null);
  if ((role === 'employee' || role === 'admin') && !locationId) throw new Error('Location is required.');
  const shiftId = employeeData.shiftId || null;
  const leaveEntitlements = role === 'employee' ? normalizeLeaveEntitlements(employeeData.leaveEntitlements) : null;
  if (shiftId) {
    const [shifts] = await pool.query('SELECT id, location_id FROM shifts WHERE id = ?', [shiftId]);
    if (!shifts[0] || (shifts[0].location_id && Number(shifts[0].location_id) !== Number(locationId))) {
      throw new Error('The selected shift is not available for this location.');
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      'INSERT INTO users (id, username, password, role, name, position, age, employee_code, location_id, shift_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', 
      [id, username, await hashPassword(password), role, name, position, age || null, employeeCode || null, locationId, shiftId]
    );
    if (leaveEntitlements) {
      await connection.query(
        `INSERT INTO employee_leave_entitlements (user_id, leave_year, paid_days, unpaid_days, birthday_days, paternity_days)
         VALUES (?, YEAR(CURDATE()), ?, ?, ?, ?)`,
        [id, leaveEntitlements.paid, leaveEntitlements.unpaid, leaveEntitlements.birthday, leaveEntitlements.paternity]
      );
    }
    await connection.commit();
    return getUserById(id);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new Error('Username already exists.');
    throw error;
  } finally {
    connection.release();
  }
}

async function createEmployee(employeeData, actor) {
  return createUser(employeeData, 'employee', actor);
}

async function createAdmin(adminData, actor) {
  return createUser(adminData, 'admin', actor);
}

async function updateAdmin(adminId, adminData, actor) {
  if (!actor || actor.role !== 'superadmin') throw new Error('Only a superadmin can edit an admin.');
  const pool = requirePool();
  const { name, position, username, password, age, locationId } = adminData;
  if (!name || !position || !username || !locationId) throw new Error('Name, position, username, and location are required.');
  const values = [name, position, username, age || null, locationId];
  let passwordClause = '';
  if (password) {
    passwordClause = ', password = ?';
    values.push(await hashPassword(password));
  }
  values.push(adminId);
  try {
    await pool.query(
      `UPDATE users SET name = ?, position = ?, username = ?, age = ?, location_id = ?${passwordClause}
       WHERE id = ? AND role = 'admin'`,
      values
    );
    return getUserById(adminId);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new Error('Admin username already exists.');
    throw error;
  }
}

async function updateEmployee(employeeId, employeeData, actor) {
  const pool = requirePool();
  const { name, position, username, password, age, employeeCode } = employeeData;
  if (!name || !position || !username || !employeeCode) {
    throw new Error('Name, position, username, and employee ID code are required.');
  }

  const leaveEntitlements = employeeData.leaveEntitlements === undefined
    ? null
    : normalizeLeaveEntitlements(employeeData.leaveEntitlements);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [employees] = await connection.query(
      `SELECT id FROM users WHERE id = ? AND role = 'employee'${actor && actor.role !== 'superadmin' ? ' AND location_id = ?' : ''} FOR UPDATE`,
      actor && actor.role !== 'superadmin' ? [employeeId, actor.locationId] : [employeeId]
    );
    if (!employees[0]) {
      await connection.rollback();
      return null;
    }
    const values = [name, position, username, age || null, employeeCode];
    let passwordClause = '';
    if (password) {
      passwordClause = ', password = ?';
      values.push(await hashPassword(password));
    }
    values.push(employeeId);
    await connection.query(
      `UPDATE users SET name = ?, position = ?, username = ?, age = ?, employee_code = ?${passwordClause} WHERE id = ?`,
      values
    );
    if (leaveEntitlements) {
      await connection.query(
        `INSERT INTO employee_leave_entitlements (user_id, leave_year, paid_days, unpaid_days, birthday_days, paternity_days)
         VALUES (?, YEAR(CURDATE()), ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE paid_days = VALUES(paid_days), unpaid_days = VALUES(unpaid_days),
           birthday_days = VALUES(birthday_days), paternity_days = VALUES(paternity_days)`,
        [employeeId, leaveEntitlements.paid, leaveEntitlements.unpaid, leaveEntitlements.birthday, leaveEntitlements.paternity]
      );
    }
    await connection.commit();
    return getUserById(employeeId);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new Error('Employee username already exists.');
    throw error;
  } finally {
    connection.release();
  }
}

async function deleteEmployee(employeeId, actor) {
  const pool = requirePool();
  const [result] = await pool.query(
    `UPDATE users SET is_active = FALSE WHERE id = ? AND role = 'employee' AND is_active = TRUE${actor && actor.role !== 'superadmin' ? ' AND location_id = ?' : ''}`,
    actor && actor.role !== 'superadmin' ? [employeeId, actor.locationId] : [employeeId]
  );
  return result.affectedRows > 0;
}

async function deleteAdmin(adminId, currentAdminId, actor) {
  const pool = requirePool();
  if (Number(adminId) === Number(currentAdminId) || !actor || actor.role !== 'superadmin') return false;
  const [result] = await pool.query(
    "UPDATE users SET is_active = FALSE WHERE id = ? AND role = 'admin' AND is_active = TRUE",
    [adminId]
  );
  return result.affectedRows > 0;
}

async function assignUser(userId, assignment, actor) {
  if (!actor || !['admin', 'superadmin'].includes(actor.role)) throw new Error('Admin access is required to assign shifts.');
  const pool = requirePool();
  const { shiftId, adminId } = assignment;
  const [users] = await pool.query('SELECT id, role, location_id FROM users WHERE id = ? AND is_active = TRUE', [userId]);
  const user = users[0];
  if (!user || !['employee', 'admin'].includes(user.role)) throw new Error('Employee or admin not found.');
  if (actor.role === 'admin' && (user.role !== 'employee' || Number(user.location_id) !== Number(actor.locationId))) {
    throw new Error('You can only change shifts for employees at your location.');
  }

  if (shiftId) {
    const [shifts] = await pool.query('SELECT id, location_id FROM shifts WHERE id = ?', [shiftId]);
    if (!shifts[0] || (shifts[0].location_id && Number(shifts[0].location_id) !== Number(user.location_id))) {
      throw new Error('The selected shift is not available for this user.');
    }
  }
  if (actor.role === 'admin') {
    await pool.query('UPDATE users SET shift_id = ? WHERE id = ?', [shiftId || null, userId]);
    return getUserById(userId);
  }
  if (adminId && user.role !== 'employee') throw new Error('Only employees can be assigned to an admin.');
  if (adminId) {
    const [admins] = await pool.query("SELECT id, location_id FROM users WHERE id = ? AND role = 'admin' AND is_active = TRUE", [adminId]);
    if (!admins[0] || Number(admins[0].location_id) !== Number(user.location_id)) {
      throw new Error('The selected admin must belong to the employee location.');
    }
  }
  await pool.query('UPDATE users SET shift_id = ?, manager_admin_id = ? WHERE id = ?', [shiftId || null, adminId || null, userId]);
  return getUserById(userId);
}

async function getDeletedUsers(actor) {
  const pool = requirePool();
  const locationFilter = actor && actor.role === 'admin' ? ' AND u.location_id = ?' : '';
  const params = actor && actor.role === 'admin' ? [actor.locationId] : [];
  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.role, u.name, u.position, u.age, u.employee_code,
            u.location_id, l.name AS location_name
     FROM users u LEFT JOIN locations l ON l.id = u.location_id
     WHERE u.is_active = FALSE${locationFilter}
     ORDER BY u.id`,
    params
  );
  return rows.map(mapUser);
}

async function restoreUser(userId, actor) {
  const pool = requirePool();
  const locationFilter = actor && actor.role === 'admin' ? ' AND location_id = ?' : '';
  const params = actor && actor.role === 'admin' ? [userId, actor.locationId] : [userId];
  const [result] = await pool.query(
    `UPDATE users SET is_active = TRUE WHERE id = ? AND is_active = FALSE${locationFilter}`,
    params
  );
  return result.affectedRows > 0;
}

module.exports = {
  mapUser,
  getUsers,
  getUserById,
  updateOwnProfile,
  addProfileDocument,
  getProfileDocuments,
  getProfileDocument,
  createEmployee,
  createAdmin,
  updateAdmin,
  updateEmployee,
  getDeletedUsers,
  restoreUser,
  deleteEmployee,
  deleteAdmin,
  assignUser
};
