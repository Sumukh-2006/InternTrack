// app/api/recruiter/form-options/route.js
// Choices and policy defaults for the recruiter's posting and offer forms
import { NextResponse } from 'next/server';
const { query } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');
const { getApprovedRecruiter } = require('../../../../lib/recruiter');
const { getPolicyDefaults } = require('../../../../lib/policies');

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const user = requireAuth(request, ['recruiter']);
    await getApprovedRecruiter(user);
    const [skills, defaults] = await Promise.all([
      query('SELECT skill_id, name, category FROM skill ORDER BY category, name'),
      getPolicyDefaults(),
    ]);
    return NextResponse.json({ allSkills: skills.rows, defaults });
  } catch (err) {
    console.error('Form options error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
