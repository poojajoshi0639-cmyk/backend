const {
  getUsers,
  updateOwnProfile,
  addProfileDocument: addProfileDocumentRecord,
  getProfileDocuments: getProfileDocumentsRecord,
  getProfileDocument: getProfileDocumentRecord,
  createEmployee,
  createAdmin,
  updateEmployee: updateEmployeeRecord,
  updateAdmin: updateAdminRecord,
  getDeletedUsers: getDeletedUsersRecord,
  deleteEmployee,
  restoreUser: restoreUserRecord,
  deleteAdmin,
  assignUser: assignUserRecord
} = require('../services/userService');

async function getEmployees(req, res) {
  try {
    return res.json(await getUsers(req.user, req.query.locationId));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load users.' });
  }
}

async function updateProfile(req, res) {
  try {
    const profile = await updateOwnProfile(req.user.id, req.body);
    if (!profile) return res.status(404).json({ message: 'Profile not found' });
    return res.json(profile);
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to update profile' });
  }
}

async function addProfileDocument(req, res) {
  try {
    return res.status(201).json(await addProfileDocumentRecord(req.user.id, req.body));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to upload document.' });
  }
}

async function getProfileDocuments(req, res) {
  try {
    return res.json(await getProfileDocumentsRecord(req.params.id, req.user));
  } catch (error) {
    const status = error.message.includes('cannot view') ? 403 : 503;
    return res.status(status).json({ message: error.message || 'Unable to load profile documents.' });
  }
}

async function getProfileDocument(req, res) {
  try {
    const document = await getProfileDocumentRecord(req.params.id, req.params.documentId, req.user);
    if (!document) return res.status(404).json({ message: 'Document not found.' });
    return res.json(document);
  } catch (error) {
    const status = error.message.includes('cannot view') ? 403 : 503;
    return res.status(status).json({ message: error.message || 'Unable to load profile document.' });
  }
}

async function addEmployee(req, res) {
  try {
    return res.status(201).json(await createEmployee(req.body, req.user));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to add employee' });
  }
}

async function addAdmin(req, res) {
  try {
    return res.status(201).json(await createAdmin(req.body, req.user));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to add admin' });
  }
}

async function updateAdmin(req, res) {
  try {
    const admin = await updateAdminRecord(req.params.id, req.body, req.user);
    if (!admin) return res.status(404).json({ message: 'Admin not found' });
    return res.json(admin);
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to update admin' });
  }
}

async function updateEmployee(req, res) {
  try {
    const employee = await updateEmployeeRecord(req.params.id, req.body, req.user);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    return res.json(employee);
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to update employee' });
  }
}

async function getDeletedUsers(req, res) {
  try {
    return res.json(await getDeletedUsersRecord(req.user));
  } catch (error) {
    return res.status(503).json({ message: error.message || 'Unable to load deleted accounts.' });
  }
}

async function restoreUser(req, res) {
  try {
    const restored = await restoreUserRecord(req.params.id, req.user);
    if (!restored) return res.status(404).json({ message: 'Deleted account not found.' });
    return res.json({ message: 'Previous account and data restored successfully.' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to restore account.' });
  }
}

async function removeEmployee(req, res) {
  try {
    const removed = await deleteEmployee(req.params.id, req.user);
    if (!removed) return res.status(404).json({ message: 'Employee not found' });
    return res.json({ message: 'Employee deleted successfully' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to delete employee' });
  }
}

async function removeAdmin(req, res) {
  try {
    const removed = await deleteAdmin(req.params.id, req.user.id, req.user);
    if (!removed) {
      return res.status(400).json({ message: 'You cannot delete yourself or this admin does not exist.' });
    }
    return res.json({ message: 'Admin deleted successfully' });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to delete admin' });
  }
}

async function assignUser(req, res) {
  try {
    return res.json(await assignUserRecord(req.params.id, req.body, req.user));
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Unable to assign employee.' });
  }
}

module.exports = {
  getEmployees,
  updateProfile,
  addProfileDocument,
  getProfileDocuments,
  getProfileDocument,
  addEmployee,
  addAdmin,
  updateAdmin,
  updateEmployee,
  getDeletedUsers,
  removeEmployee,
  restoreUser,
  removeAdmin,
  assignUser
};
