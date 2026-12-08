const { getDbPool } = require('../config/database');

function requirePool() {
  const pool = getDbPool();
  if (!pool) throw new Error('Database is unavailable. Start MySQL and try again.');
  return pool;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function getPublicHolidays(year) {
  const requestedYear = Number(year || new Date().getFullYear());
  if (!Number.isInteger(requestedYear) || requestedYear < 2000 || requestedYear > 2100) {
    throw new Error('Choose a valid calendar year.');
  }
  const [rows] = await requirePool().query(
    `SELECT id, name, DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date, description
     FROM public_holidays WHERE YEAR(holiday_date) = ? ORDER BY holiday_date, name`,
    [requestedYear]
  );
  return rows;
}

async function createPublicHoliday(input = {}, actorId) {
  const name = String(input.name || '').trim();
  const date = String(input.date || '');
  const description = String(input.description || '').trim();
  if (!name || name.length > 120) throw new Error('Holiday name is required and must be 120 characters or fewer.');
  if (!isValidDate(date)) throw new Error('Choose a valid holiday date.');
  if (description.length > 500) throw new Error('Description must be 500 characters or fewer.');

  const id = Date.now();
  try {
    await requirePool().query(
      `INSERT INTO public_holidays (id, name, holiday_date, description, created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [id, name, date, description || null, actorId]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new Error('This holiday is already on the calendar for that date.');
    throw error;
  }
  return { id, name, date, description: description || null };
}

async function deletePublicHoliday(id) {
  const [result] = await requirePool().query('DELETE FROM public_holidays WHERE id = ?', [id]);
  return result.affectedRows > 0;
}

module.exports = { getPublicHolidays, createPublicHoliday, deletePublicHoliday };