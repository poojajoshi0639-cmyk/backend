const { getShifts, createShift, deleteShift } = require('../services/shiftService');

async function listShifts(req, res) {
  try {
    return res.json(await getShifts(req.query.locationId, req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load shifts.' });
  }
}

async function addShift(req, res) {
  try {
    return res.status(201).json(await createShift(req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to add shift.' });
  }
}

async function removeShift(req, res) {
  try {
    if (!await deleteShift(req.params.id)) return res.status(404).json({ message: 'Shift not found.' });
    return res.json({ message: 'Shift deleted successfully.' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to delete shift.' });
  }
}

module.exports = { listShifts, addShift, removeShift };