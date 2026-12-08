const { getDbPool } = require('../config/database');

function requirePool() {
  const pool = getDbPool();
  if (!pool) throw new Error('Database is unavailable. Start MySQL and try again.');
  return pool;
}

function validateTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

async function getShifts(locationId, actor) {
  const pool = requirePool();
  let locationFilter = '';
  let values = [];
  if (actor?.role === 'admin') {
    locationFilter = actor.locationId
      ? 'WHERE s.location_id IS NULL OR s.location_id = ?'
      : 'WHERE s.location_id IS NULL';
    values = actor.locationId ? [actor.locationId] : [];
  } else if (locationId) {
    locationFilter = 'WHERE s.location_id IS NULL OR s.location_id = ?';
    values = [locationId];
  }
  const [rows] = await pool.query(
    `SELECT s.id, s.location_id AS locationId, COALESCE(l.name, 'All locations') AS locationName, s.name,
      TIME_FORMAT(s.start_time, '%H:%i') AS startTime,
      TIME_FORMAT(s.end_time, '%H:%i') AS endTime
      FROM shifts s LEFT JOIN locations l ON l.id = s.location_id
      ${locationFilter}
      ORDER BY l.name, s.start_time, s.name`,
    values
  );
  return rows;
}

async function createShift(shiftData) {
  const pool = requirePool();
  const { locationId, name, startTime, endTime } = shiftData;
  if (!String(name || '').trim() || !validateTime(startTime) || !validateTime(endTime)) {
    throw new Error('Shift name, start time, and end time are required.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [duplicates] = await connection.query(
      'SELECT id FROM shifts WHERE name = ? AND location_id <=> ? LIMIT 1',
      [String(name).trim(), locationId || null]
    );
    if (duplicates.length) throw new Error('A shift with that name already exists.');
    const id = Date.now();
    await connection.query(
      'INSERT INTO shifts (id, location_id, name, start_time, end_time) VALUES (?, ?, ?, ?, ?)',
      [id, locationId || null, String(name).trim(), startTime, endTime]
    );
    await connection.commit();
    return (await getShifts(locationId)).find((shift) => Number(shift.id) === id);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new Error('A shift with that name already exists at this location.');
    throw error;
  } finally {
    connection.release();
  }
}

async function deleteShift(shiftId) {
  const pool = requirePool();
  await pool.query('UPDATE users SET shift_id = NULL WHERE shift_id = ?', [shiftId]);
  const [result] = await pool.query('DELETE FROM shifts WHERE id = ?', [shiftId]);
  return result.affectedRows > 0;
}

module.exports = { getShifts, createShift, deleteShift };