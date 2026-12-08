const regularizationService = require('../services/regularizationService');

async function submitRegularization(req, res) {
  try {
    const request = await regularizationService.createRequest(req.user, req.body);
    return res.status(201).json(request);
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to submit regularization request.' });
  }
}

async function getMyRegularizations(req, res) {
  try {
    return res.json(await regularizationService.getMyRequests(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load your requests.' });
  }
}

async function getRegularizationInbox(req, res) {
  try {
    return res.json(await regularizationService.getInbox(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load review requests.' });
  }
}

async function getRegularizationNotifications(req, res) {
  try {
    return res.json(await regularizationService.getNotificationCounts(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load notifications.' });
  }
}

async function getRegularizationAttachment(req, res) {
  try {
    const attachment = await regularizationService.getAttachment(req.params.id, req.user);
    if (!attachment) return res.status(404).json({ message: 'Attachment not found.' });
    return res.json(attachment);
  } catch (error) {
    return res.status(403).json({ message: error.message || 'Unable to access attachment.' });
  }
}

async function decideRegularization(req, res) {
  try {
    const { decision } = req.body || {};
    return res.json(await regularizationService.decideRequest(req.params.id, req.user, decision, req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to review this request.' });
  }
}

module.exports = {
  submitRegularization,
  getMyRegularizations,
  getRegularizationInbox,
  getRegularizationNotifications,
  getRegularizationAttachment,
  decideRegularization
};
