// app/api/student/withdraw/route.js
import { NextResponse } from 'next/server';
const { query } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const user = requireAuth(request, ['student']);
    const { applicationId } = await request.json().catch(() => ({}));
    const id = Number(applicationId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: 'A valid applicationId is required' }, { status: 400 });
    }

    const owned = await query(
      `SELECT a.student_id FROM application a
       JOIN student s ON a.student_id = s.student_id
       WHERE a.application_id = $1 AND s.user_id = $2`,
      [id, user.userId]
    );
    if (owned.rows.length === 0) {
      return NextResponse.json({ error: 'Forbidden: This application is not yours or does not exist.' }, { status: 403 });
    }

    await query('CALL sp_withdraw_application($1, $2);', [id, owned.rows[0].student_id]);
    return NextResponse.json({ message: 'Application withdrawn.', applicationId: id });
  } catch (err) {
    console.error('Withdraw error:', err);
    return NextResponse.json({ error: err.message || 'Failed to withdraw' }, { status: err.status || 400 });
  }
}
