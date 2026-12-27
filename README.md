<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <img src="docs/assets/banner-light.svg" width="100%" alt="InternTrack: campus placements, minus the chaos">
</picture>

<br><br>

**[Live demo](https://dbms-mini-project-sand.vercel.app)** &nbsp;·&nbsp; **[Watch the video](#watch-it-in-under-a-minute)** &nbsp;·&nbsp; **[Run it locally](#run-it-locally)** &nbsp;·&nbsp; **[Read the docs](#dig-deeper)**

<img src="https://img.shields.io/badge/Next.js_14-0a0a0a?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 14">
<img src="https://img.shields.io/badge/PostgreSQL_16-3b6b8f?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16">
<img src="https://img.shields.io/badge/pgvector-3b6b8f?style=flat-square" alt="pgvector">
<img src="https://img.shields.io/badge/MongoDB_7-16a34a?style=flat-square&logo=mongodb&logoColor=white" alt="MongoDB 7">

</div>

## Watch it in under a minute

https://github.com/user-attachments/assets/a1177800-beaf-430f-bea6-122f110dbaff

## What it does

InternTrack runs a college's internship season in one place. Students apply and get ranked matches, recruiters hire, and the placement cell sets the rules. The rules live **inside the database**, so no screen or API can skip them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/features-dark.svg">
  <img src="docs/assets/features-light.svg" width="100%" alt="Smart match, safe offers, no clashes">
</picture>

| The problem | How InternTrack handles it |
|---|---|
| Good candidates are missed by keyword search | Scores blend **60% skill match + 40% vector similarity** |
| A student holds several offers and blocks others | Accepting one offer **withdraws the rest in the same transaction** |
| Two students race for the last seat | **Row locks** (`SELECT ... FOR UPDATE`) let only one succeed |
| Two recruiters book the same student at once | A **trigger** rejects overlapping interviews |
| Someone edits the history | Stage history and audit logs are **append-only** |

## Inside the app

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screen-applicants.png" alt="Recruiter view with ranked applicants"><br><b>Recruiter:</b> applicants ranked by fit</td>
    <td width="50%"><img src="docs/assets/screen-pipeline.png" alt="Student application board"><br><b>Student:</b> every application on one board</td>
  </tr>
  <tr>
    <td><img src="docs/assets/screen-interviews.png" alt="Interview scheduling screen"><br><b>Recruiter:</b> interviews and feedback</td>
    <td><img src="docs/assets/screen-admin.png" alt="Placement cell dashboard"><br><b>Placement cell:</b> the whole campus at a glance</td>
  </tr>
</table>

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg">
  <img src="docs/assets/architecture-light.svg" width="100%" alt="Student, recruiter and admin portals call Next.js, which uses PostgreSQL and MongoDB">
</picture>

- **PostgreSQL** holds anything that must never be wrong: applications, offers, seats and interviews.
- **pgvector** compares student and job profiles as 384-number vectors, using an HNSW index.
- **MongoDB** holds flexible data: resumes, interview feedback, reviews and notifications that expire on their own.

> The vectors come from a deterministic, keyword-based projection in [`lib/embeddings.js`](lib/embeddings.js), not a neural model. Scores are for ranking, not probabilities.

<details>
<summary><b>See the offer-acceptance logic</b></summary>

<br>

```sql
-- Lock the posting so competing students queue up
SELECT * FROM internship_posting WHERE posting_id = v_posting_id FOR UPDATE;

-- Accept this offer
UPDATE offer SET status = 'accepted', responded_at = CURRENT_TIMESTAMP WHERE offer_id = p_offer_id;
UPDATE application SET current_stage = 'Accepted' WHERE application_id = v_app_id;

-- Release everything else this student was holding
UPDATE application SET current_stage = 'Withdrawn'
WHERE student_id = p_student_id AND application_id != v_app_id
  AND current_stage IN ('Applied', 'Shortlisted', 'Interview', 'Offered');
```

Simplified. The full procedure is in [`docs/07_sql_implementation.md`](docs/07_sql_implementation.md).

</details>

## Try the live demo

Open the **[demo](https://dbms-mini-project-sand.vercel.app)** and pick a role on the home page, or sign in with one of these sample accounts (password `password123`):

| Role | Email |
|---|---|
| Student | `sumukh.student@pes.edu` |
| Recruiter | `sarah.recruiter@google.com` |
| Placement cell | `admin@pes.edu` |

All people and postings in the demo are sample data.

## Run it locally

You need Node.js 18+ and Docker.

```bash
git clone https://github.com/Sumukh-2006/InternTrack.git
cd InternTrack
cp .env.example .env
npm install

docker compose up -d     # PostgreSQL + MongoDB
npm run db:migrate       # tables, triggers, procedures
npm run db:seed          # sample data (wipes existing data first)
npm run dev              # http://localhost:3000
```

<details>
<summary><b>Tests</b></summary>

<br>

```bash
npm test
```

`npm run db:migrate` and `npm run db:seed` erase data, so both refuse to run on a remote database. To update a live one, use `node scripts/migrate.js --only=007_integrity_fixes.sql`, `npm run db:reembed` and `npm run db:seed:mongo`, which keep what is there.

Before a live demo, `npm run demo:refresh` backs up the online databases to `~/InternTrack-backups` and resets them to fresh sample data. It reads `DATABASE_URL` and `MONGODB_URI` from `.env.live`, which is never committed.

The suite covers database constraints, triggers, two students racing for one seat, vector search, MongoDB pipelines, login, and checks that one company can't touch another's data. It needs the databases running and seeded. See [`tests/`](tests) and the [recorded results](docs/12_testing_results.md).

</details>

<details>
<summary><b>Project layout</b></summary>

<br>

```text
app/       pages and 32 API routes (student, recruiter, admin)
lib/       database clients, login, embeddings, MongoDB pipelines
db/        SQL schema and migrations
scripts/   migrate, seed, trigger demos
tests/     database and HTTP tests
docs/      design documents
```

</details>

## Dig deeper

| Start here | Database design | Results |
|---|---|---|
| [Objectives](docs/01_objectives.md) | [ER diagram](docs/03_er_diagram.md) | [Test results](docs/12_testing_results.md) |
| [Requirements](docs/02_functional_requirements.md) | [Schema and BCNF proof](docs/04_relational_schema.md) | [Limitations and roadmap](docs/13_conclusion.md) |
| [Architecture](docs/10_architecture.md) | [Why two databases](docs/05_db_choice_justification.md) | [Execution guide](docs/COMPLETE_EXECUTION_GUIDE.md) |
| [Key queries](docs/09_important_queries.md) | [SQL](docs/07_sql_implementation.md) · [NoSQL + vectors](docs/08_nosql_vector_implementation.md) | [Data dictionary](docs/06_data_dictionary.md) |

---

<div align="center">
<sub>Built by <b><a href="https://github.com/Sumukh-2006">Sumukh Shandilya</a></b> with <b><a href="https://github.com/SoumikSinha">Phant0m</a></b> (test suite and validation) · PES University</sub>
</div>
