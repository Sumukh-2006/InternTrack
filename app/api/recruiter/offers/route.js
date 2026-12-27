// app/api/recruiter/offers/route.js
import { NextResponse } from 'next/server';
const { query } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');
const { assertCanManageApplication } = require('../../../../lib/recruiter');
const { getPolicyDefaults } = require('../../../../lib/policies');
const { notifyUser } = require('../../../../lib/notifications');

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const user = requireAuth(request, ['recruiter', 'admin']);
    const body = await request.json();
    const { applicationId, stipend, startDate, expiryDays } = body;

    if (!applicationId || !stipend || !startDate) {
      return NextResponse.json({ error: 'Application ID, stipend, and start date are required' }, { status: 400 });
    }

    // Authorization: Verify recruiter belongs to the company owning the posting
    await assertCanManageApplication(user, parseInt(applicationId, 10));

    const days = expiryDays ? Number(expiryDays) : (await getPolicyDefaults()).offerExpiryDays;
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      return NextResponse.json({ error: 'Offer expiry must be a whole number from 1 to 90 days' }, { status: 400 });
    }

    // Call stored procedure sp_issue_offer
    await query(
      `CALL sp_issue_offer($1, $2, $3, $4, $5, NULL);`,
      [
        parseInt(applicationId),
        parseFloat(stipend),
        new Date(startDate),
        days,
        user.userId,
      ]
    );

    // Fetch student info to insert notification in MongoDB
    const appRes = await query(
      `SELECT a.student_id, s.user_id, s.full_name, p.title AS posting_title, c.name AS company_name
       FROM application a
       JOIN student s ON a.student_id = s.student_id
       JOIN internship_posting p ON a.posting_id = p.posting_id
       JOIN company c ON p.company_id = c.company_id
       WHERE a.application_id = $1`,
      [applicationId]
    );

    if (appRes.rows.length > 0) {
      const { user_id: studentUserId, posting_title, company_name } = appRes.rows[0];
      await notifyUser(studentUserId, {
        type: 'OFFER_ISSUED',
        title: `Offer Received from ${company_name}!`,
        message: `Congratulations! ${company_name} has issued an internship offer for ${posting_title} with stipend ₹${stipend}/mo. Please respond before expiry.`,
      });
    }

    return NextResponse.json({
      message: 'Offer issued successfully. Candidate transitioned to Offered stage.',
      applicationId,
    }, { status: 201 });
  } catch (err) {
    console.error('Issue offer error:', err);
    return NextResponse.json({ error: err.message || 'Failed to issue offer' }, { status: err.status || 400 });
  }
}
