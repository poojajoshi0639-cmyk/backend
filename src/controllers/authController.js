const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config/database');
const { getDbPool } = require('../config/database');
const { verifyPassword, hashPassword, isPasswordHash } = require('../utils/password');

async function loginUser(req, res) {
  try {
    const { username, password, role } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required.' });
    }

    const pool = getDbPool();
    if (!pool) return res.status(503).json({ message: 'Database is unavailable.' });

    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.password, u.role, u.name, u.position, u.age, u.employee_code,
              u.location_id, l.name AS location_name, u.shift_id, s.name AS shift_name,
              s.start_time AS shift_start_time, s.end_time AS shift_end_time,
              u.manager_admin_id, manager.name AS admin_name
       FROM users u
       LEFT JOIN locations l ON l.id = u.location_id
       LEFT JOIN shifts s ON s.id = u.shift_id
       LEFT JOIN users manager ON manager.id = u.manager_admin_id
       WHERE u.username = ? AND u.is_active = TRUE
       LIMIT 1`,
      [String(username).trim()]
    );

    const user = rows[0];
    const roleMatches = user && (!role || (role === 'admin'
      ? ['admin', 'superadmin'].includes(user.role)
      : user.role === role));

    if (!roleMatches || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    if (!isPasswordHash(user.password)) {
      await pool.query('UPDATE users SET password = ? WHERE id = ?', [await hashPassword(password), user.id]);
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, locationId: user.location_id, locationName: user.location_name },
      jwtSecret,
      { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
    );

    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        position: user.position,
        age: user.age,
        employeeCode: user.employee_code,
        role: user.role,
        locationId: user.location_id,
        locationName: user.location_name,
        shiftId: user.shift_id,
        shiftName: user.shift_name,
        shiftStartTime: user.shift_start_time,
        shiftEndTime: user.shift_end_time,
        adminId: user.manager_admin_id,
        adminName: user.admin_name
      }
    });
  } catch (error) {
    return res.status(503).json({ message: 'Database is unavailable.' });
  }
}

module.exports = { loginUser };
