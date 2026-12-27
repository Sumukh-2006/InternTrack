// app/api/admin/verifications/route.js
import { NextResponse } from 'next/server';
const { query, withTransaction } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    requireAuth(request, ['admin']);

    const sql = `
      SELECT 
        c.company_id,
        c.name,
        c.website,
        c.industry,
        c.size,
        c.verified,
        c.created_at,
        (
          SELECT json_agg(json_build_object(
            'recruiter_id', r.recruiter_id,
            'user_id', r.user_id,
            'email', u.email,
            'designation', r.designation
          ))
          FROM recruiter r
          JOIN app_user u ON r.user_id = u.user_id
          WHERE r.company_id = c.company_id
        ) AS recruiters
      FROM company c
      WHERE c.verified = FALSE
      ORDER BY c.created_at ASC;
    `;

    const res = await query(sql);
    const recruiters = await query(`
      SELECT r.recruiter_id, r.designation, r.created_at, u.email, c.name AS company_name
      FROM recruiter r
      JOIN app_user u ON r.user_id = u.user_id
      JOIN company c ON r.company_id = c.company_id
      WHERE NOT r.approved AND u.is_active
      ORDER BY r.created_at ASC
    `);
    return NextResponse.json({ pendingCompanies: res.rows, pendingRecruiters: recruiters.rows });
  } catch (err) {
    console.error('Fetch verifications error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}

/** Approves a request to join an existing company, or rejects it and deactivates the account. */
async function reviewRecruiter(admin, recruiterId, action) {
  const approve = action === 'approve';
  const found = await withTransaction(async (client) => {
    const res = await client.query(
      `SELECT user_id FROM recruiter WHERE recruiter_id = $1 AND NOT approved FOR UPDATE`,
      [recruiterId]
    );
    if (res.rows.length === 0) return false;
    if (approve) {
      await client.query('UPDATE recruiter SET approved = TRUE WHERE recruiter_id = $1', [recruiterId]);
    } else {
      await client.query('UPDATE app_user SET is_active = FALSE WHERE user_id = $1', [res.rows[0].user_id]);
    }
    await client.query(
      `INSERT INTO audit_log (action, entity, entity_id, actor_id, details) VALUES ($1, 'recruiter', $2, $3, $4)`,
      [approve ? 'RECRUITER_APPROVED' : 'RECRUITER_REJECTED', recruiterId, admin.userId, JSON.stringify({ action })]
    );
    return true;
  });
  if (!found) return NextResponse.json({ error: 'No pending request found for this recruiter' }, { status: 404 });
  return NextResponse.json({ message: `Recruiter ${approve ? 'approved' : 'rejected'}`, recruiterId });
}

export async function POST(request) {
  try {
    const user = requireAuth(request, ['admin']);
    const body = await request.json();
    const { companyId, recruiterId, action } = body; // action: 'approve' or 'reject'

    if (recruiterId && ['approve', 'reject'].includes(action)) {
      return await reviewRecruiter(user, Number(recruiterId), action);
    }

    if (!companyId || !action || !['approve', 'reject'].includes(action)) {
      return NextResponse.json({ error: 'Valid companyId and action (approve/reject) are required' }, { status: 400 });
    }

    if (action === 'approve') {
      await query(
        `UPDATE company SET verified = TRUE, verified_by = $1 WHERE company_id = $2`,
        [user.userId, companyId]
      );
      await query(`
        INSERT INTO audit_log (action, entity, entity_id, actor_id, details)
        VALUES ('COMPANY_VERIFIED', 'company', $1, $2, '{"action":"approved"}')
      `, [companyId, user.userId]);

      return NextResponse.json({ message: 'Company verified successfully', companyId });
    } else {
      await query(
        `UPDATE company SET verified = FALSE, verified_by = NULL WHERE company_id = $1`,
        [companyId]
      );
      await query(`
        INSERT INTO audit_log (action, entity, entity_id, actor_id, details)
        VALUES ('COMPANY_REJECTED', 'company', $1, $2, '{"action":"rejected"}')
      `, [companyId, user.userId]);

      return NextResponse.json({ message: 'Company rejected', companyId });
    }
  } catch (err) {
    console.error('Process verification error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
