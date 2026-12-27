// lib/policies.js
const { query } = require('./db');

// Limits for the policies the placement cell can edit
const EDITABLE_POLICIES = {
  max_active_applications: { min: 1, max: 50, integer: true },
  offer_expiry_days: { min: 1, max: 90, integer: true },
  min_cgpa_default: { min: 0, max: 10, integer: false },
};

/** Returns an error message, or null if the value is allowed. */
function validatePolicy(key, value) {
  if (key === 'one_offer_rule') {
    return 'The one-offer rule is enforced by a database index and cannot be switched off.';
  }
  const rule = EDITABLE_POLICIES[key];
  if (!rule) return `Unknown policy: ${key}`;
  const text = String(value).trim();
  const num = Number(text);
  if (text === '' || !Number.isFinite(num) || num < rule.min || num > rule.max || (rule.integer && !Number.isInteger(num))) {
    return `${key} must be a ${rule.integer ? 'whole number' : 'number'} from ${rule.min} to ${rule.max}.`;
  }
  return null;
}

/** Defaults that apply when a recruiter leaves the field out. */
async function getPolicyDefaults() {
  const res = await query(`SELECT key, value FROM policy_config WHERE key IN ('offer_expiry_days', 'min_cgpa_default')`);
  const values = Object.fromEntries(res.rows.map((r) => [r.key, r.value]));
  return {
    offerExpiryDays: parseInt(values.offer_expiry_days, 10) || 7,
    minCgpa: parseFloat(values.min_cgpa_default) || 0,
  };
}

module.exports = { validatePolicy, getPolicyDefaults };
