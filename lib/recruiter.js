// lib/recruiter.js
const { query } = require('./db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Loads the signed-in recruiter and their company. Throws 403 until the placement cell has
 * approved them, so nobody can reach a company's applicants just by typing its name at sign-up.
 */
async function getApprovedRecruiter(user) {
  const res = await query(
    `SELECT r.recruiter_id, r.company_id, r.approved, c.name AS company_name, c.verified
     FROM recruiter r
     JOIN company c ON r.company_id = c.company_id
     WHERE r.user_id = $1`,
    [user.userId]
  );
  const recruiter = res.rows[0];
  if (!recruiter) throw httpError(404, 'Recruiter profile not found');
  if (!recruiter.approved) {
    throw httpError(403, `Forbidden: Your request to join ${recruiter.company_name} is waiting for placement cell approval.`);
  }
  return recruiter;
}

/**
 * For recruiters, checks that an application belongs to their company. Admins may access any.
 */
async function assertCanManageApplication(user, applicationId) {
  if (user.role !== 'recruiter') return;
  const recruiter = await getApprovedRecruiter(user);
  const res = await query(
    `SELECT p.company_id FROM application a
     JOIN internship_posting p ON a.posting_id = p.posting_id
     WHERE a.application_id = $1`,
    [applicationId]
  );
  if (res.rows[0]?.company_id !== recruiter.company_id) {
    throw httpError(403, 'Forbidden: This candidate applied to another company.');
  }
}

module.exports = { getApprovedRecruiter, assertCanManageApplication, httpError };
