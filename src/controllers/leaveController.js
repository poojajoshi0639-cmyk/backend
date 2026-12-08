const leaveService = require('../services/leaveService');

async function submitLeave(req, res) {
  try {
    return res.status(201).json(await leaveService.createRequest(req.user, req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to submit leave request.' });
  }
}

async function getMyLeaveRequests(req, res) {
  try {
    return res.json(await leaveService.getMyRequests(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load your leave requests.' });
  }
}

async function getLeaveInbox(req, res) {
  try {
    return res.json(await leaveService.getInbox(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load leave requests.' });
  }
}

async function getLeaveHistory(req, res) {
  try {
    return res.json(await leaveService.getHistory(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load leave history.' });
  }
}

async function getLeaveNotifications(req, res) {
  try {
    return res.json(await leaveService.getNotificationCounts(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load leave notifications.' });
  }
}

async function decideLeave(req, res) {
  try {
    return res.json(await leaveService.decideRequest(req.params.id, req.user, req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to review leave request.' });
  }
}

module.exports = { submitLeave, getMyLeaveRequests, getLeaveInbox, getLeaveHistory, getLeaveNotifications, decideLeave };