// tests/workflow_fixes.test.js
// End-to-end checks of the student, recruiter and admin workflows over HTTP
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

const { pool, query } = require('../lib/db');
const { getMongoDb, closeMongoConnection } = require('../lib/mongo');
const { createToken } = require('../lib/auth');

const PORT = 3006;
const BASE = `http://localhost:${PORT}`;
const DAY_MS = 86400000;
const servers = [];
let counter = 0;
const uid = () => `wf${Date.now()}${++counter}`;

async function startServer(port, env = {}) {
  const mode = fs.existsSync(path.join(ROOT, '.next/BUILD_ID')) ? 'start' : 'dev';
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', mode, '-p', String(port)], {
    cwd: ROOT, stdio: 'ignore', env: { ...process.env, ...env },
  });
  servers.push(child);
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/api/auth/me`)).ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server did not start on port ${port}`);
}

async function api(token, method, url, body, base = BASE) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function newUser(role) {
  const email = `${uid()}@example.com`;
  const res = await query(`INSERT INTO app_user (email, password_hash, role) VALUES ($1, 'x', $2) RETURNING user_id`, [email, role]);
  return { userId: res.rows[0].user_id, email, token: createToken({ userId: res.rows[0].user_id, email, role }) };
}

async function newStudent() {
  const user = await newUser('student');
  const res = await query(
    `INSERT INTO student (user_id, dept_id, usn, full_name, year, cgpa, grad_year)
     VALUES ($1, 1, $2, 'Flow Student', 3, 9, 2027) RETURNING student_id`, [user.userId, uid()]);
  return { ...user, studentId: res.rows[0].student_id };
}

async function newRecruiter() {
  const user = await newUser('recruiter');
  const company = `Flow Co ${uid()}`;
  const c = await query(`INSERT INTO company (name, industry, verified) VALUES ($1, 'Tech', TRUE) RETURNING company_id`, [company]);
  const r = await query(`INSERT INTO recruiter (user_id, company_id, designation) VALUES ($1, $2, 'HR') RETURNING recruiter_id`, [user.userId, c.rows[0].company_id]);
  return { ...user, company, companyId: c.rows[0].company_id, recruiterId: r.rows[0].recruiter_id };
}

async function newApplication(recruiter, student, stage) {
  const p = await query(
    `INSERT INTO internship_posting (company_id, recruiter_id, title, description, openings, deadline, start_date)
     VALUES ($1, $2, 'Flow Role', 'x', 2, now() + interval '10 days', now() + interval '40 days') RETURNING posting_id`,
    [recruiter.companyId, recruiter.recruiterId]);
  const a = await query(`INSERT INTO application (student_id, posting_id, current_stage) VALUES ($1, $2, $3) RETURNING application_id`,
    [student.studentId, p.rows[0].posting_id, stage]);
  return { postingId: p.rows[0].posting_id, applicationId: a.rows[0].application_id };
}

const issueOffer = (recruiter, applicationId, extra = {}) =>
  api(recruiter.token, 'POST', '/api/recruiter/offers', { applicationId, stipend: 50000, startDate: new Date(Date.now() + 60 * DAY_MS), ...extra });
const stageOf = async (id) => (await query('SELECT current_stage FROM application WHERE application_id = $1', [id])).rows[0].current_stage;
const offerOf = async (id) => (await query('SELECT * FROM offer WHERE application_id = $1', [id])).rows[0];

test.before(() => startServer(PORT));
test.after(async () => {
  servers.forEach((s) => s.kill('SIGTERM'));
  await closeMongoConnection();
  await pool.end();
});

test('Withdraw: a student withdraws their own offer-stage application and the offer closes', async () => {
  const [recruiter, student] = [await newRecruiter(), await newStudent()];
  const { applicationId } = await newApplication(recruiter, student, 'Shortlisted');
  assert.equal((await issueOffer(recruiter, applicationId)).status, 201);
  assert.equal((await api(student.token, 'POST', '/api/student/withdraw', { applicationId })).status, 200);
  assert.equal(await stageOf(applicationId), 'Withdrawn');
  const offer = await offerOf(applicationId);
  assert.equal(offer.status, 'declined');
  assert.equal((await api(student.token, 'POST', '/api/student/offers', { offerId: offer.offer_id, action: 'accept' })).status, 400);
  const history = await query(`SELECT changed_by FROM application_stage_history WHERE application_id = $1 AND to_stage = 'Withdrawn'`, [applicationId]);
  assert.equal(history.rows[0].changed_by, student.userId);
});

test("Withdraw: another student's application is refused", async () => {
  const [recruiter, owner, other] = [await newRecruiter(), await newStudent(), await newStudent()];
  const { applicationId } = await newApplication(recruiter, owner, 'Applied');
  assert.equal((await api(other.token, 'POST', '/api/student/withdraw', { applicationId })).status, 403);
  assert.equal(await stageOf(applicationId), 'Applied');
});

test('Posting: recruiter loads skills and policy defaults, then creates a posting with them', async () => {
  const recruiter = await newRecruiter();
  const options = await api(recruiter.token, 'GET', '/api/recruiter/form-options');
  assert.equal(options.status, 200);
  assert.ok(options.body.allSkills.length > 0);
  const created = await api(recruiter.token, 'POST', '/api/recruiter/postings', {
    title: 'Backend Intern', description: 'Build APIs', openings: 1,
    deadline: new Date(Date.now() + 10 * DAY_MS), startDate: new Date(Date.now() + 40 * DAY_MS),
    skills: [{ skillId: options.body.allSkills[0].skill_id, isMandatory: true, minLevel: 3 }],
  });
  assert.equal(created.status, 201);
  const row = await query(
    `SELECT p.min_cgpa, count(ps.skill_id)::int AS skills FROM internship_posting p
     LEFT JOIN posting_skill ps USING (posting_id) WHERE posting_id = $1 GROUP BY p.posting_id`, [created.body.postingId]);
  assert.equal(row.rows[0].skills, 1);
  assert.equal(Number(row.rows[0].min_cgpa), options.body.defaults.minCgpa);
  const doc = await (await getMongoDb()).collection('posting_documents').findOne({ posting_id: created.body.postingId });
  assert.equal(doc.raw_jd, 'Build APIs');
});

test('Stages: recruiters cannot set Offered or Accepted themselves', async () => {
  const [recruiter, student] = [await newRecruiter(), await newStudent()];
  const { applicationId } = await newApplication(recruiter, student, 'Shortlisted');
  for (const newStage of ['Offered', 'Accepted', 'Withdrawn']) {
    const res = await api(recruiter.token, 'POST', '/api/recruiter/applications/bulk-stage', { applicationIds: [applicationId], newStage });
    assert.equal(res.status, 400, newStage);
  }
  await assert.rejects(query(`CALL sp_advance_stage($1, 'Offered', $2)`, [applicationId, recruiter.userId]), /without an offer/);
  await issueOffer(recruiter, applicationId);
  await assert.rejects(query(`CALL sp_advance_stage($1, 'Accepted', $2)`, [applicationId, recruiter.userId]), /Only the student/);
});

test('Offers: an accepted offer cannot be declined, a pending one can', async () => {
  const [recruiter, student, second] = [await newRecruiter(), await newStudent(), await newStudent()];
  const a = await newApplication(recruiter, student, 'Interview');
  await issueOffer(recruiter, a.applicationId);
  const offerId = (await offerOf(a.applicationId)).offer_id;
  assert.equal((await api(student.token, 'POST', '/api/student/offers', { offerId, action: 'accept' })).status, 200);
  assert.equal((await api(student.token, 'POST', '/api/student/offers', { offerId, action: 'decline' })).status, 400);
  assert.equal((await offerOf(a.applicationId)).status, 'accepted');
  assert.equal(await stageOf(a.applicationId), 'Accepted');

  const b = await newApplication(recruiter, second, 'Interview');
  await issueOffer(recruiter, b.applicationId);
  const pending = (await offerOf(b.applicationId)).offer_id;
  assert.equal((await api(second.token, 'POST', '/api/student/offers', { offerId: pending, action: 'decline' })).status, 200);
  assert.equal((await offerOf(b.applicationId)).status, 'declined');
  assert.equal(await stageOf(b.applicationId), 'Rejected');
});

test('Offers: an expired offer returns the candidate to Interview and can be issued again', async () => {
  const [recruiter, student] = [await newRecruiter(), await newStudent()];
  const { applicationId } = await newApplication(recruiter, student, 'Interview');
  await issueOffer(recruiter, applicationId);
  await query(`UPDATE offer SET issued_at = now() - interval '9 days', expires_at = now() - interval '1 day' WHERE application_id = $1`, [applicationId]);
  assert.equal((await api(student.token, 'GET', '/api/student/pipeline')).status, 200);
  assert.equal((await offerOf(applicationId)).status, 'expired');
  assert.equal(await stageOf(applicationId), 'Interview');
  assert.equal((await issueOffer(recruiter, applicationId)).status, 201);
  assert.equal((await offerOf(applicationId)).status, 'pending');
});

test('Company boundaries: funnel and interview feedback are limited to the own company', async () => {
  const [owner, outsider, student] = [await newRecruiter(), await newRecruiter(), await newStudent()];
  const { applicationId, postingId } = await newApplication(owner, student, 'Shortlisted');
  const scheduled = await api(owner.token, 'POST', '/api/recruiter/interviews', { applicationId, roundNo: 1, scheduledAt: new Date(Date.now() + 3 * DAY_MS) });
  assert.equal(scheduled.status, 201);
  const { interviewId } = scheduled.body;
  const notice = await (await getMongoDb()).collection('notifications').findOne({ user_id: student.userId });
  assert.equal(notice.type, 'INTERVIEW_SCHEDULED');

  assert.equal((await api(outsider.token, 'GET', `/api/recruiter/analytics/funnel?postingId=${postingId}`)).body.funnel.length, 0);
  assert.equal((await api(owner.token, 'GET', `/api/recruiter/analytics/funnel?postingId=${postingId}`)).body.funnel.length, 1);
  assert.equal((await api(outsider.token, 'GET', '/api/recruiter/interviews')).body.interviews.length, 0);
  assert.equal((await api(owner.token, 'GET', '/api/recruiter/interviews')).body.interviews.length, 1);

  const feedback = { interviewId, rubric: { dsa: 4 } };
  assert.equal((await api(outsider.token, 'POST', '/api/recruiter/interviews/feedback', feedback)).status, 403);
  assert.equal((await api(owner.token, 'POST', '/api/recruiter/interviews/feedback', { ...feedback, interviewId: 99999999 })).status, 404);
  assert.equal((await api(owner.token, 'POST', '/api/recruiter/interviews/feedback', feedback)).status, 200);
});

test('Registration: joining an existing company is blocked until an admin approves', async () => {
  const [owner, admin] = [await newRecruiter(), await newUser('admin')];
  const join = async () => {
    const email = `${uid()}@example.com`;
    const res = await api(null, 'POST', '/api/auth/register', { role: 'recruiter', email, password: 'password123', companyName: owner.company, designation: 'HR' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.approved, false);
    const { userId, recruiterId } = res.body.user;
    return { email, recruiterId, token: createToken({ userId, email, role: 'recruiter' }) };
  };
  const blocked = ['/api/recruiter/dashboard', '/api/recruiter/postings', '/api/recruiter/interviews', '/api/recruiter/analytics/funnel', '/api/recruiter/form-options', '/api/recruiter/candidates/1/similar'];

  const joiner = await join();
  for (const url of blocked) assert.equal((await api(joiner.token, 'GET', url)).status, 403, url);
  const queue = await api(admin.token, 'GET', '/api/admin/verifications');
  assert.ok(queue.body.pendingRecruiters.some((r) => r.recruiter_id === joiner.recruiterId));
  assert.equal((await api(joiner.token, 'POST', '/api/admin/verifications', { recruiterId: joiner.recruiterId, action: 'approve' })).status, 403);
  assert.equal((await api(admin.token, 'POST', '/api/admin/verifications', { recruiterId: joiner.recruiterId, action: 'approve' })).status, 200);
  assert.equal((await api(joiner.token, 'GET', '/api/recruiter/dashboard')).status, 200);

  const rejected = await join();
  assert.equal((await api(admin.token, 'POST', '/api/admin/verifications', { recruiterId: rejected.recruiterId, action: 'reject' })).status, 200);
  assert.equal((await api(null, 'POST', '/api/auth/login', { email: rejected.email, password: 'password123' })).status, 403);
});

test('Policies: values are validated, the one-offer rule is locked, and offer expiry uses the policy', async () => {
  const admin = await newUser('admin');
  const put = (key, value) => api(admin.token, 'PUT', '/api/admin/policies', { key, value });
  assert.equal((await put('one_offer_rule', 'false')).status, 400);
  assert.equal((await put('offer_expiry_days', 'soon')).status, 400);
  assert.equal((await put('nope', '1')).status, 400);
  const original = (await query(`SELECT value FROM policy_config WHERE key = 'offer_expiry_days'`)).rows[0].value;
  try {
    assert.equal((await put('offer_expiry_days', '12')).status, 200);
    const [recruiter, student] = [await newRecruiter(), await newStudent()];
    const { applicationId } = await newApplication(recruiter, student, 'Interview');
    await issueOffer(recruiter, applicationId);
    const offer = await offerOf(applicationId);
    assert.equal(Math.round((offer.expires_at - offer.issued_at) / DAY_MS), 12);
  } finally {
    await query(`UPDATE policy_config SET value = $1 WHERE key = 'offer_expiry_days'`, [original]);
  }
});

test('Skill demand: closed postings are not counted', async () => {
  const recruiter = await newRecruiter();
  const { postingId } = await newApplication(recruiter, await newStudent(), 'Applied');
  const skill = await query(`INSERT INTO skill (name, category) VALUES ($1, 'Test') RETURNING skill_id`, [uid()]);
  const skillId = skill.rows[0].skill_id;
  await query('INSERT INTO posting_skill (posting_id, skill_id) VALUES ($1, $2)', [postingId, skillId]);
  const demand = async () => {
    await query('REFRESH MATERIALIZED VIEW mv_skill_demand');
    return Number((await query('SELECT demand_postings_count AS n FROM mv_skill_demand WHERE skill_id = $1', [skillId])).rows[0].n);
  };
  assert.equal(await demand(), 1);
  await query(`UPDATE internship_posting SET status = 'closed' WHERE posting_id = $1`, [postingId]);
  assert.equal(await demand(), 0);
});

test('MongoDB down: reviews report 503, while the PostgreSQL dashboard still loads', async () => {
  const port = PORT + 1;
  await startServer(port, { MONGODB_URI: 'mongodb://127.0.0.1:1/none' });
  const base = `http://localhost:${port}`;
  const student = await newStudent();
  assert.equal((await api(null, 'GET', '/api/reviews', undefined, base)).status, 503);
  assert.equal((await api(student.token, 'POST', '/api/reviews', { companyId: 1, ratings: {}, text: 'x' }, base)).status, 503);
  const dashboard = await api(student.token, 'GET', '/api/student/dashboard', undefined, base);
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.notificationsUnavailable, true);
});

test('students can search postings by meaning, and filters still apply', async () => {
  const student = await newStudent();
  const find = async (params) => {
    const res = await api(student.token, 'GET', `/api/student/postings?${new URLSearchParams(params)}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.meaningUnavailable, false);
    return res.body;
  };

  const games = await find({ q: 'I want to make video games', match: 'meaning' });
  assert.match(games.postings[0].title, /Game Development/);
  assert.ok(games.postings[0].similarity > 0.2);
  assert.equal(games.closeMatch, true);

  const remote = await find({ q: 'I want to make video games', match: 'meaning', mode: 'remote' });
  assert.ok(remote.postings.length > 0);
  assert.ok(remote.postings.every((p) => p.mode === 'remote'));

  const unrelated = await find({ q: 'chocolate cake recipe', match: 'meaning' });
  assert.equal(unrelated.closeMatch, false);
  assert.ok(unrelated.postings.length <= 3);

  const exact = await find({ q: 'I want to make video games' });
  assert.equal(exact.postings.length, 0);
});

test('a new student gets a vector once they describe themselves, and recommendations follow it', async () => {
  const student = await newStudent();
  const top = async () => (await api(student.token, 'GET', '/api/student/recommendations')).body.recommendations;
  assert.ok((await top()).length > 0, 'an empty profile still gets recommendations');

  const saved = await api(student.token, 'PUT', '/api/student/profile', { about: 'I love designing games and physics engines', skills: [] });
  assert.equal(saved.status, 200);
  const row = await query('SELECT vector_dims(profile_embedding) AS dims FROM student WHERE student_id = $1', [student.studentId]);
  assert.equal(row.rows[0].dims, 384);
  assert.match((await top())[0].title, /Game Development/);
});

test('model down: saving still works, search falls back, and vectors are repaired afterwards', async () => {
  const port = 3008;
  const down = `http://localhost:${port}`;
  await startServer(port, { EMBEDDING_MODEL_DIR: '/nonexistent' });
  const [student, recruiter] = [await newStudent(), await newRecruiter()];
  const studentRow = async () => (await query('SELECT embedding_stale AS stale, profile_embedding IS NOT NULL AS has FROM student WHERE student_id = $1', [student.studentId])).rows[0];

  const profile = await api(student.token, 'PUT', '/api/student/profile', { about: 'Studies volcanoes and lava', skills: [] }, down);
  assert.equal(profile.status, 200);
  assert.equal(profile.body.matchingUpdated, false);
  assert.deepEqual(await studentRow(), { stale: true, has: false });

  const posting = await api(recruiter.token, 'POST', '/api/recruiter/postings', {
    title: 'Volcanology Intern', description: 'Measure lava flow and predict eruptions', openings: 1, minCgpa: 0,
    deadline: new Date(Date.now() + 10 * DAY_MS), startDate: new Date(Date.now() + 40 * DAY_MS),
  }, down);
  assert.equal(posting.status, 201);

  const registered = await api(null, 'POST', '/api/auth/register', {
    email: `${uid()}@example.com`, password: 'password123', role: 'student', usn: uid(), fullName: 'New Student', deptId: 1, cgpa: 8, about: 'Backend',
  }, down);
  assert.ok([200, 201].includes(registered.status));

  const resume = await api(student.token, 'POST', '/api/student/resume', { rawText: 'Python' }, down);
  assert.equal(resume.status, 200);

  const words = await api(student.token, 'GET', '/api/student/postings?match=meaning&q=volcanology', undefined, down);
  assert.equal(words.body.meaningUnavailable, true);
  assert.equal(words.body.postings[0].posting_id, posting.body.postingId);
  assert.equal((await api(student.token, 'GET', '/api/student/recommendations', undefined, down)).status, 200);

  // The main server has a working model: one search repairs what was postponed
  await api(student.token, 'GET', '/api/student/postings?match=meaning&q=anything');
  assert.deepEqual(await studentRow(), { stale: false, has: true });
  const found = await api(student.token, 'GET', `/api/student/postings?${new URLSearchParams({ match: 'meaning', q: 'mountains that explode' })}`);
  assert.equal(found.body.postings[0].posting_id, posting.body.postingId);
});

test('vector queries down: recommendations rank by skills and search uses exact words', async () => {
  // A role that may not run pgvector's distance function makes every <=> query fail
  const role = uid();
  const fn = 'cosine_distance(vector, vector)';
  await query(`CREATE ROLE ${role} LOGIN PASSWORD 'test'`);
  await query(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${role}`);
  await query(`REVOKE EXECUTE ON FUNCTION ${fn} FROM PUBLIC`);
  try {
    const url = new URL(process.env.DATABASE_URL);
    url.username = role;
    url.password = 'test';
    const port = 3009;
    const base = `http://localhost:${port}`;
    await startServer(port, { DATABASE_URL: url.href });
    const demo = (await query("SELECT user_id FROM app_user WHERE email = 'sumukh.student@pes.edu'")).rows[0];
    const token = createToken({ userId: demo.user_id, email: 'sumukh.student@pes.edu', role: 'student' });

    const recs = await api(token, 'GET', '/api/student/recommendations', undefined, base);
    assert.equal(recs.status, 200);
    assert.equal(recs.body.vectorsUnavailable, true);
    assert.ok(recs.body.recommendations.length > 0);
    assert.ok(recs.body.recommendations.every((r) => r.semantic_similarity === null && Number(r.hybrid_score) === Number(r.skill_score)));

    const search = await api(token, 'GET', '/api/student/postings?match=meaning&q=firewall', undefined, base);
    assert.equal(search.body.meaningUnavailable, true);
    assert.match(search.body.postings[0].title, /Network Security/);
  } finally {
    await query(`GRANT EXECUTE ON FUNCTION ${fn} TO PUBLIC`);
  }
});
