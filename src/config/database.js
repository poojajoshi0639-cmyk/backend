const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const dbSsl = process.env.DB_SSL === 'true'
  ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
  : undefined;

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be configured in production.');
}

const config = {
  port: Number(process.env.PORT || 5000),
  jwtSecret: process.env.JWT_SECRET || 'development-only-secret-change-me',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'attendance_db',
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    ssl: dbSsl,
    enableKeepAlive: true
  }
};

let pool = null;

async function initializeDatabase() {
  if (pool) {
    await pool.query('SELECT 1');
    return pool;
  }

  try {
    pool = mysql.createPool(config.db);
    await pool.query('SELECT 1');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT PRIMARY KEY,
        username VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        role ENUM('superadmin', 'admin', 'employee') NOT NULL DEFAULT 'employee',
        name VARCHAR(150) NOT NULL,
        position VARCHAR(150) NOT NULL,
        age INT NULL,
        employee_code VARCHAR(50) NULL UNIQUE,
        location_id BIGINT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS employee_leave_entitlements (
        user_id BIGINT NOT NULL,
        leave_year SMALLINT NOT NULL,
        paid_days SMALLINT UNSIGNED NOT NULL DEFAULT 12,
        unpaid_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
        birthday_days SMALLINT UNSIGNED NOT NULL DEFAULT 1,
        paternity_days SMALLINT UNSIGNED NOT NULL DEFAULT 15,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, leave_year),
        CONSTRAINT leave_entitlements_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      INSERT INTO employee_leave_entitlements (user_id, leave_year)
      SELECT id, YEAR(CURDATE()) FROM users WHERE role = 'employee'
      ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS leave_requests (
        id BIGINT PRIMARY KEY,
        requester_id BIGINT NOT NULL,
        reviewer_id BIGINT NOT NULL,
        requester_role ENUM('employee', 'admin') NOT NULL,
        leave_type ENUM('paid', 'unpaid', 'birthday', 'paternity') NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        days SMALLINT UNSIGNED NOT NULL,
        reason VARCHAR(1000) NOT NULL,
        status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
        reviewer_reason VARCHAR(1000) NULL,
        requester_notified BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        decided_at DATETIME NULL,
        INDEX leave_reviewer_status (reviewer_id, status),
        INDEX leave_requester_created (requester_id, created_at),
        CONSTRAINT leave_requester_fk FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT leave_reviewer_fk FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public_holidays (
        id BIGINT PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        holiday_date DATE NOT NULL,
        description VARCHAR(500) NULL,
        created_by BIGINT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY public_holidays_date_name (holiday_date, name),
        INDEX public_holidays_date (holiday_date),
        CONSTRAINT public_holidays_creator_fk FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS locations (
        id BIGINT PRIMARY KEY,
        name VARCHAR(150) NOT NULL UNIQUE,
        building_number VARCHAR(100) NULL,
        city VARCHAR(150) NULL,
        district VARCHAR(150) NULL,
        state VARCHAR(150) NULL,
        pin_code VARCHAR(20) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const [locationColumns] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'locations'`,
      [config.db.database]
    );
    const existingLocationColumns = new Set(locationColumns.map((column) => column.COLUMN_NAME));
    if (!existingLocationColumns.has('building_number')) await pool.query('ALTER TABLE locations ADD COLUMN building_number VARCHAR(100) NULL');
    if (!existingLocationColumns.has('city')) await pool.query('ALTER TABLE locations ADD COLUMN city VARCHAR(150) NULL');
    if (!existingLocationColumns.has('district')) await pool.query('ALTER TABLE locations ADD COLUMN district VARCHAR(150) NULL');
    if (!existingLocationColumns.has('state')) await pool.query('ALTER TABLE locations ADD COLUMN state VARCHAR(150) NULL');
    if (!existingLocationColumns.has('pin_code')) await pool.query('ALTER TABLE locations ADD COLUMN pin_code VARCHAR(20) NULL');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS shifts (
        id BIGINT PRIMARY KEY,
        location_id BIGINT NULL,
        name VARCHAR(100) NOT NULL,
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT shifts_location_fk FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
        UNIQUE KEY shifts_location_name (location_id, name)
      )
    `);
    await pool.query('ALTER TABLE shifts MODIFY location_id BIGINT NULL');
    const [userColumns] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'`,
      [config.db.database]
    );
    const existingColumns = new Set(userColumns.map((column) => column.COLUMN_NAME));
    if (!existingColumns.has('age')) {
      await pool.query('ALTER TABLE users ADD COLUMN age INT NULL');
    }
    if (!existingColumns.has('employee_code')) {
      await pool.query('ALTER TABLE users ADD COLUMN employee_code VARCHAR(50) NULL UNIQUE');
    }
    if (!existingColumns.has('location_id')) {
      await pool.query('ALTER TABLE users ADD COLUMN location_id BIGINT NULL');
    }
    if (!existingColumns.has('is_active')) {
      await pool.query('ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE');
    }
    if (!existingColumns.has('shift_id')) {
      await pool.query('ALTER TABLE users ADD COLUMN shift_id BIGINT NULL');
    }
    if (!existingColumns.has('manager_admin_id')) {
      await pool.query('ALTER TABLE users ADD COLUMN manager_admin_id BIGINT NULL');
    }
    await pool.query("ALTER TABLE users MODIFY role ENUM('superadmin', 'admin', 'employee') NOT NULL DEFAULT 'employee'");
    const bootstrapUsername = process.env.BOOTSTRAP_SUPERADMIN_USERNAME?.trim();
    const bootstrapPassword = process.env.BOOTSTRAP_SUPERADMIN_PASSWORD;
    const bootstrapName = process.env.BOOTSTRAP_SUPERADMIN_NAME?.trim() || 'Super Admin';
    if (bootstrapUsername && bootstrapPassword) {
      const [existingUsers] = await pool.query(
        'SELECT id FROM users WHERE username = ? LIMIT 1',
        [bootstrapUsername]
      );
      const passwordHash = await bcrypt.hash(bootstrapPassword, 12);
      if (existingUsers.length > 0) {
        await pool.query(
          'UPDATE users SET password = ?, role = ?, name = ?, position = ?, is_active = TRUE WHERE id = ?',
          [passwordHash, 'superadmin', bootstrapName, 'Super Administrator', existingUsers[0].id]
        );
      } else {
        const [idResult] = await pool.query('SELECT COALESCE(MAX(id), 1000000000) + 1 AS next_id FROM users');
        await pool.query(
          'INSERT INTO users (id, username, password, role, name, position, is_active) VALUES (?, ?, ?, ?, ?, ?, TRUE)',
          [idResult[0].next_id, bootstrapUsername, passwordHash, 'superadmin', bootstrapName, 'Super Administrator']
        );
      }
      console.log(`Bootstrap superadmin '${bootstrapUsername}' is ready.`);
    }
    await pool.query("ALTER TABLE users MODIFY role ENUM('superadmin', 'admin', 'employee') NOT NULL DEFAULT 'employee'");
    await pool.query("UPDATE users SET location_id = 1 WHERE location_id IS NULL");
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attendance (
        id BIGINT PRIMARY KEY,
        user_id BIGINT NOT NULL,
        location_id BIGINT NULL,
        date DATE NOT NULL,
        check_in VARCHAR(20),
        check_out VARCHAR(20),
        working_hours VARCHAR(20),
        working_seconds INT NOT NULL DEFAULT 0,
        status ENUM('Present', 'Late') NOT NULL,
        status_override ENUM('Present', 'Late', 'Absent') NULL,
        raw_check_in DATETIME,
        raw_check_out DATETIME,
        shift_start_time TIME NULL,
        shift_end_time TIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT attendance_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attendance_status_changes (
        id BIGINT PRIMARY KEY,
        user_id BIGINT NOT NULL,
        changed_by BIGINT NOT NULL,
        date DATE NOT NULL,
        status ENUM('Present', 'Late', 'Absent') NOT NULL,
        reason VARCHAR(1000) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX attendance_status_user_date (user_id, date),
        CONSTRAINT attendance_status_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT attendance_status_actor_fk FOREIGN KEY (changed_by) REFERENCES users(id)
      )
    `);
    await pool.query("ALTER TABLE attendance_status_changes MODIFY status ENUM('Present', 'Late', 'Absent') NOT NULL");
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attendance_regularization_requests (
        id BIGINT PRIMARY KEY,
        requester_id BIGINT NOT NULL,
        reviewer_id BIGINT NOT NULL,
        requester_role ENUM('employee', 'admin') NOT NULL,
        shift_id BIGINT NULL,
        shift_label VARCHAR(50) NOT NULL,
        shift_start_time TIME NULL,
        shift_end_time TIME NULL,
        attendance_date DATE NOT NULL,
        requested_check_in TIME NOT NULL,
        requested_check_out TIME NOT NULL,
        reason VARCHAR(1000) NOT NULL,
        attachment_name VARCHAR(255) NULL,
        attachment_type VARCHAR(100) NULL,
        attachment_data LONGTEXT NULL,
        status ENUM('pending', 'accepted', 'rejected') NOT NULL DEFAULT 'pending',
        reviewer_reason VARCHAR(1000) NULL,
        requester_notified BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        decided_at DATETIME NULL,
        INDEX regularization_reviewer_status (reviewer_id, status),
        INDEX regularization_requester_created (requester_id, created_at),
        CONSTRAINT regularization_requester_fk FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT regularization_reviewer_fk FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    const [regularizationColumns] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'attendance_regularization_requests'`,
      [config.db.database]
    );
    const existingRegularizationColumns = new Set(regularizationColumns.map((column) => column.COLUMN_NAME));
    if (!existingRegularizationColumns.has('shift_id')) await pool.query('ALTER TABLE attendance_regularization_requests ADD COLUMN shift_id BIGINT NULL AFTER requester_role');
    if (!existingRegularizationColumns.has('shift_start_time')) await pool.query('ALTER TABLE attendance_regularization_requests ADD COLUMN shift_start_time TIME NULL AFTER shift_label');
    if (!existingRegularizationColumns.has('shift_end_time')) await pool.query('ALTER TABLE attendance_regularization_requests ADD COLUMN shift_end_time TIME NULL AFTER shift_start_time');
    if (!existingRegularizationColumns.has('decision_check_in')) await pool.query('ALTER TABLE attendance_regularization_requests ADD COLUMN decision_check_in TIME NULL');
    if (!existingRegularizationColumns.has('decision_check_out')) await pool.query('ALTER TABLE attendance_regularization_requests ADD COLUMN decision_check_out TIME NULL');
    if (!existingRegularizationColumns.has('decision_status')) await pool.query("ALTER TABLE attendance_regularization_requests ADD COLUMN decision_status ENUM('Present', 'Late', 'Absent') NULL");
    await pool.query(`
     CREATE TABLE IF NOT EXISTS profile_documents (
        id BIGINT PRIMARY KEY,
        user_id BIGINT NOT NULL,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(100) NOT NULL,
        data LONGTEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX profile_documents_user_created (user_id, created_at),
        CONSTRAINT profile_documents_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    const [attendanceIndexes] = await pool.query('SHOW INDEX FROM attendance WHERE Key_name = ?', ['attendance_user_date']);
    if (attendanceIndexes.length > 0) {
      const [userIndexes] = await pool.query('SHOW INDEX FROM attendance WHERE Key_name = ?', ['attendance_user_idx']);
      if (userIndexes.length === 0) await pool.query('ALTER TABLE attendance ADD INDEX attendance_user_idx (user_id)');
      await pool.query('ALTER TABLE attendance DROP INDEX attendance_user_date');
    }
    const [attendanceColumns] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'attendance'`,
      [config.db.database]
    );
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'raw_check_out')) {
      await pool.query('ALTER TABLE attendance ADD COLUMN raw_check_out DATETIME NULL AFTER raw_check_in');
    }
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'location_id')) {
      await pool.query('ALTER TABLE attendance ADD COLUMN location_id BIGINT NULL AFTER user_id');
    }
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'working_seconds')) {
      await pool.query('ALTER TABLE attendance ADD COLUMN working_seconds INT NOT NULL DEFAULT 0 AFTER working_hours');
    }
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'shift_start_time')) {
      await pool.query('ALTER TABLE attendance ADD COLUMN shift_start_time TIME NULL AFTER raw_check_out');
    }
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'shift_end_time')) {
      await pool.query('ALTER TABLE attendance ADD COLUMN shift_end_time TIME NULL AFTER shift_start_time');
    }
    if (!attendanceColumns.some((column) => column.COLUMN_NAME === 'status_override')) {
      await pool.query("ALTER TABLE attendance ADD COLUMN status_override ENUM('Present', 'Late', 'Absent') NULL AFTER status");
    }
    await pool.query("UPDATE attendance SET status_override = NULL WHERE status_override = 'Late'");
    await pool.query("ALTER TABLE attendance MODIFY status_override ENUM('Present', 'Late', 'Absent') NULL");
    await pool.query('UPDATE attendance a INNER JOIN users u ON u.id = a.user_id SET a.location_id = u.location_id WHERE a.location_id IS NULL');
    await pool.query(`
      UPDATE attendance
      SET working_seconds = GREATEST(0, IFNULL(TIMESTAMPDIFF(SECOND, raw_check_in, raw_check_out), 0))
      WHERE raw_check_in IS NOT NULL AND raw_check_out IS NOT NULL
    `);
    await pool.query(`
      UPDATE attendance
      SET working_hours = CONCAT(
        FLOOR(working_seconds / 3600), 'h ',
        FLOOR((working_seconds % 3600) / 60), 'm'
      )
      WHERE raw_check_in IS NOT NULL AND raw_check_out IS NOT NULL
    `);
    console.log('MySQL database connected successfully.');
    return pool;
  } catch (error) {
    if (pool) await pool.end().catch(() => {});
    pool = null;
    console.error('Unable to connect to MySQL. The attendance server was not started.', error.message);
    throw error;
  }
}

function getDbPool() {
  return pool;
}

module.exports = {
  ...config,
  initializeDatabase,
  getDbPool
};
