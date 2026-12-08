const { getLocations, createLocation, deleteLocation, searchWorldLocations } = require('../services/locationService');

async function listLocations(req, res) {
  try {
    return res.json(await getLocations());
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load locations.' });
  }
}

async function addLocation(req, res) {
  try {
    return res.status(201).json(await createLocation(req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to add location' });
  }
}

async function removeLocation(req, res) {
  try {
    if (!await deleteLocation(req.params.id, req.body?.reassignToLocationId)) return res.status(404).json({ message: 'Location not found.' });
    return res.json({ message: 'Location deleted successfully.' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to delete location.' });
  }
}

async function searchLocations(req, res) {
  try {
    return res.json(await searchWorldLocations(req.query.q));
  } catch (error) {
    return res.status(502).json({ message: error.message || 'Unable to search locations' });
  }
}

module.exports = { listLocations, addLocation, removeLocation, searchLocations };
