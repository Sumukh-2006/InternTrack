// scripts/seed_mongo.js
// Fills MongoDB with sample documents that match the rows already in PostgreSQL.
// Only adds what is missing, so it is safe on a live database.
//
//   npm run db:seed:mongo
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { pool, query } = require('../lib/db');
const { getMongoDb, initMongoIndexes, closeMongoConnection } = require('../lib/mongo');

const DAY_MS = 86400000;

const REVIEWS = [
  {
    company: 'Google',
    ratings: { mentorship: 5, learning: 5, work_life_balance: 4, compensation: 5 },
    text: 'Working on Google Cloud was the best engineering experience of my undergraduate degree. True distributed systems at scale.',
    tags: ['Mentorship', 'High Scale', 'Go', 'PPO Offered'],
    daysAgo: 30,
  },
  {
    company: 'Microsoft',
    ratings: { mentorship: 4, learning: 5, work_life_balance: 5, compensation: 4 },
    text: 'Great work culture and supportive team. Got to work on Azure ML pipelines directly impacting customers.',
    tags: ['Work Culture', 'Azure', 'Machine Learning'],
    daysAgo: 45,
  },
  {
    company: 'Amazon',
    ratings: { mentorship: 4, learning: 4, work_life_balance: 3, compensation: 5 },
    text: 'Fast paced development with deep ownership. AWS leadership principles are put into practice daily.',
    tags: ['Fast Paced', 'AWS', 'High Ownership'],
    daysAgo: 60,
  },
];

async function seedMongo() {
  await initMongoIndexes();
  const db = await getMongoDb();
  const addMissing = (collection, key, doc) =>
    db.collection(collection).updateOne(key, { $setOnInsert: doc }, { upsert: true });

  const students = await query(`
    SELECT s.student_id, s.full_name, s.usn, s.cgpa, s.grad_year, s.about, d.code AS dept,
           COALESCE(array_agg(sk.name ORDER BY ss.proficiency DESC, sk.name) FILTER (WHERE sk.name IS NOT NULL), '{}') AS skills
    FROM student s
    JOIN department d ON d.dept_id = s.dept_id
    LEFT JOIN student_skill ss ON ss.student_id = s.student_id
    LEFT JOIN skill sk ON sk.skill_id = ss.skill_id
    GROUP BY s.student_id, d.code`);
  for (const s of students.rows) {
    await addMissing('resumes', { student_id: s.student_id }, {
      uploaded_at: new Date(),
      raw_text: `${s.full_name} - ${s.usn}\nDepartment: ${s.dept}, PES University\nCGPA: ${s.cgpa}\nSummary: ${s.about || ''}`,
      parsed: {
        education: [{
          institution: 'PES University', degree: 'B.Tech', major: s.dept, cgpa: Number(s.cgpa),
          year: `${s.grad_year - 4}-${s.grad_year}`,
        }],
        projects: [{ name: `${s.full_name.split(' ')[0]} Systems Project`, tech: s.skills.slice(0, 3), desc: 'Sample project.' }],
        experience: [],
        certifications: [],
      },
      extracted_skills: s.skills,
    });
  }

  const postings = await query('SELECT posting_id, description FROM internship_posting');
  for (const p of postings.rows) {
    await addMissing('posting_documents', { posting_id: p.posting_id }, {
      raw_jd: p.description,
      responsibilities: [
        'Design and implement robust production components.',
        'Collaborate with global engineering teams and mentors.',
        'Participate in code reviews, design docs, and testing.',
      ],
      perks: ['Competitive monthly stipend', 'Mentorship program', 'Certificate of Completion'],
      created_at: new Date(),
    });
  }

  const interviews = await query(`
    SELECT i.interview_id, ip.recruiter_id FROM interview i
    JOIN interview_panelist ip ON ip.interview_id = i.interview_id
    ORDER BY i.interview_id LIMIT 1`);
  for (const i of interviews.rows) {
    await addMissing('interview_feedback', { interview_id: i.interview_id, panelist_id: i.recruiter_id }, {
      rubric: { dsa: 4.5, system_design: 4.8, concurrency: 4.6, communication: 4.2 },
      comments: 'Exceptional understanding of distributed locking and transaction isolation levels.',
      recommendation: 'Strong Hire',
      submitted_at: new Date(),
    });
  }

  const companies = await query('SELECT company_id, name FROM company');
  const companyIds = Object.fromEntries(companies.rows.map((c) => [c.name, c.company_id]));
  for (const { company, daysAgo, text, ...review } of REVIEWS) {
    if (!companyIds[company]) continue;
    await addMissing('experience_reviews', { company_id: companyIds[company], text }, {
      ...review,
      company_name: company,
      posting_id: null,
      student_id: null,
      student_name: 'Alumni 2024',
      created_at: new Date(Date.now() - daysAgo * DAY_MS),
    });
  }

  // Only notify about things that are still true
  const events = await query(`
    SELECT s.user_id, 'INTERVIEW_SCHEDULED' AS type, c.name || ' Interview Round ' || i.round_no || ' Scheduled' AS title,
           'Your interview for ' || p.title || ' is coming up.' AS message
    FROM interview i JOIN application a USING (application_id) JOIN student s USING (student_id)
    JOIN internship_posting p USING (posting_id) JOIN company c ON c.company_id = p.company_id
    WHERE i.status = 'scheduled' AND i.scheduled_at > CURRENT_TIMESTAMP
    UNION ALL
    SELECT s.user_id, 'OFFER_ISSUED', 'Offer Received from ' || c.name || '!',
           c.name || ' has issued an internship offer for ' || p.title || '. Please respond before the deadline.'
    FROM offer o JOIN application a USING (application_id) JOIN student s USING (student_id)
    JOIN internship_posting p USING (posting_id) JOIN company c ON c.company_id = p.company_id
    WHERE o.status = 'pending' AND o.expires_at > CURRENT_TIMESTAMP`);
  for (const { user_id, type, title, message } of events.rows) {
    await addMissing('notifications', { user_id, type, title }, {
      message,
      read: false,
      created_at: new Date(),
      expireAt: new Date(Date.now() + 30 * DAY_MS),
    });
  }

  const admin = await query(`SELECT user_id FROM app_user WHERE role = 'admin' ORDER BY user_id LIMIT 1`);
  if (admin.rows.length > 0) {
    await addMissing('activity_logs', { user_id: admin.rows[0].user_id, action: 'SYSTEM_BOOTSTRAP' }, {
      meta: { message: 'InternTrack sample data loaded' },
      ts: new Date(),
    });
  }
  console.log('MongoDB sample documents are in place.');
}

if (require.main === module) {
  seedMongo()
    .catch((err) => { console.error('MongoDB seed failed:', err.message); process.exitCode = 1; })
    .finally(async () => { await closeMongoConnection().catch(() => {}); await pool.end(); });
}

module.exports = { seedMongo };
