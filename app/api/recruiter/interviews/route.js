// app/api/recruiter/interviews/route.js
import { NextResponse } from 'next/server';
const { query, withTransaction } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');
const { getApprovedRecruiter, assertCanManageApplication, httpError } = require('../../../../lib/recruiter');
const { notifyUser } = require('../../../../lib/notifications');

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const user = requireAuth(request, ['recruiter']);
    const recruiter = await getApprovedRecruiter(user);
    const res = await query(
      `SELECT i.interview_id, i.round_no, i.scheduled_at, i.status,
              s.full_name AS candidate_name, p.title AS posting_title
       FROM interview i
       JOIN application a ON i.application_id = a.application_id
       JOIN student s ON a.student_id = s.student_id
       JOIN internship_posting p ON a.posting_id = p.posting_id
       WHERE p.company_id = $1 AND i.status <> 'cancelled'
       ORDER BY i.scheduled_at DESC`,
      [recruiter.company_id]
    );
    return NextResponse.json({ interviews: res.rows });
  } catch (err) {
    console.error('Fetch interviews error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}

export async function POST(request) {
  try {
    const user = requireAuth(request, ['recruiter', 'admin']);
    const body = await request.json();
    const { applicationId, roundNo, scheduledAt, durationMin, mode, linkOrRoom, panelistRecruiterId } = body;

    if (!applicationId || !roundNo || !scheduledAt) {
      return NextResponse.json({ error: 'applicationId, roundNo, and scheduledAt are required' }, { status: 400 });
    }

    let recruiterId = panelistRecruiterId;
    if (user.role === 'recruiter') {
      const recruiter = await getApprovedRecruiter(user);
      await assertCanManageApplication(user, parseInt(applicationId, 10));
      recruiterId = recruiter.recruiter_id;
    }

    const startsAt = new Date(scheduledAt);
    if (Number.isNaN(startsAt.getTime()) || startsAt <= new Date()) {
      return NextResponse.json({ error: 'Choose an interview time in the future' }, { status: 400 });
    }

    let interviewId;
    let application;

    await withTransaction(async (client) => {
      const appRes = await client.query(
        `SELECT a.current_stage, s.user_id, p.title
         FROM application a
         JOIN student s ON a.student_id = s.student_id
         JOIN internship_posting p ON a.posting_id = p.posting_id
         WHERE a.application_id = $1
         FOR UPDATE OF a`,
        [parseInt(applicationId, 10)]
      );
      application = appRes.rows[0];
      if (!application) throw httpError(404, 'Application not found');
      if (!['Shortlisted', 'Interview'].includes(application.current_stage)) {
        throw httpError(400, `Shortlist the candidate before scheduling an interview (current stage: ${application.current_stage}).`);
      }

      // 1. Insert interview (trigger trg_interview_clash will run BEFORE INSERT)
      const intRes = await client.query(`
        INSERT INTO interview (
          application_id, round_no, scheduled_at, duration_min, mode, link_or_room, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'scheduled')
        RETURNING interview_id;
      `, [
        parseInt(applicationId),
        parseInt(roundNo),
        startsAt,
        parseInt(durationMin) || 45,
        mode || 'online',
        linkOrRoom || 'https://meet.google.com/pes-interview',
      ]);

      interviewId = intRes.rows[0].interview_id;

      // 2. Associate panelist
      if (recruiterId) {
        await client.query(`
          INSERT INTO interview_panelist (interview_id, recruiter_id)
          VALUES ($1, $2)
          ON CONFLICT DO NOTHING;
        `, [interviewId, recruiterId]);
      }

      // 3. Move stage to Interview if currently Shortlisted
      if (application.current_stage === 'Shortlisted') {
        await client.query(`CALL sp_advance_stage($1, 'Interview', $2, 'Interview round scheduled');`, [applicationId, user.userId]);
      }
    });

    const when = startsAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    await notifyUser(application.user_id, {
      type: 'INTERVIEW_SCHEDULED',
      title: `Interview Round ${roundNo} Scheduled`,
      message: `Your interview for ${application.title} has been scheduled for ${when} IST.`,
    });

    return NextResponse.json({
      message: 'Interview round scheduled successfully',
      interviewId,
    }, { status: 201 });
  } catch (err) {
    console.error('Schedule interview error:', err);
    return NextResponse.json({ error: err.message || 'Failed to schedule interview' }, { status: err.status || 400 });
  }
}
