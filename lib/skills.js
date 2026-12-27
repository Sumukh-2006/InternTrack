// lib/skills.js

/**
 * Returns the skill names that appear in the text as whole terms, so "Java" is not found
 * inside "JavaScript" and "Go" is not found inside "Google".
 */
function findSkills(text, skillNames) {
  return skillNames.filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9+#])${escaped}(?![a-z0-9+#])`, 'i').test(text);
  });
}

module.exports = { findSkills };
