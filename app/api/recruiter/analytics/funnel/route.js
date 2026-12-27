// app/api/recruiter/analytics/funnel/route.js
import { NextResponse } from 'next/server';
const { query } = require('../../../../../lib/db');
const { requireAuth } = require('../../../../../lib/auth');
const { getApprovedRecruiter } = require('../../../../../lib/recruiter');

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const user = requireAuth(request, ['recruiter', 'admin']);
    const { searchParams } = new URL(request.url);
    const postingId = searchParams.get('postingId');

    const conditions = [];
    const params = [];
    if (user.role === 'recruiter') {
      params.push((await getApprovedRecruiter(user)).company_id);
      conditions.push(`p.company_id = $${params.length}`);
    }
    if (postingId) {
      params.push(parseInt(postingId, 10));
      conditions.push(`f.posting_id = $${params.length}`);
    }

    const sql = `
      SELECT f.*
      FROM v_posting_funnel f
      JOIN internship_posting p ON f.posting_id = p.posting_id
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY f.posting_id DESC
    `;

    const res = await query(sql, params);
    return NextResponse.json({ funnel: res.rows });
  } catch (err) {
    console.error('Funnel analytics error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
