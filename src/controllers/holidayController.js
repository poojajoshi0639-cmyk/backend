const { getPublicHolidays, createPublicHoliday, deletePublicHoliday } = require('../services/holidayService');

async function listPublicHolidays(req, res) {
  try {
    return res.json(await getPublicHolidays(req.query.year));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to load public holidays.' });
  }
}

async function addPublicHoliday(req, res) {
  try {
    return res.status(201).json(await createPublicHoliday(req.body, req.user.id));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to add public holiday.' });
  }
}

async function removePublicHoliday(req, res) {
  try {
    if (!await deletePublicHoliday(req.params.id)) return res.status(404).json({ message: 'Public holiday not found.' });
    return res.json({ message: 'Public holiday removed.' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to remove public holiday.' });
  }
}

module.exports = { listPublicHolidays, addPublicHoliday, removePublicHoliday };