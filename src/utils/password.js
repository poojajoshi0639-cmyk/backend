const bcrypt = require('bcryptjs');

async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

async function verifyPassword(password, storedPassword) {
  if (typeof storedPassword !== 'string') return false;
  if (!storedPassword.startsWith('$2')) return password === storedPassword;
  return bcrypt.compare(password, storedPassword);
}

function isPasswordHash(value) {
  return typeof value === 'string' && value.startsWith('$2');
}

module.exports = { hashPassword, verifyPassword, isPasswordHash };
