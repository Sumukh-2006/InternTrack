<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <img src="docs/assets/banner-light.svg" width="100%" alt="InternTrack: campus placements, minus the chaos">
</picture>

<br><br>

**[Live demo](https://interntrack-sumukh.vercel.app)** &nbsp;·&nbsp; **[Watch the video](#watch-it-in-under-a-minute)** &nbsp;·&nbsp; **[Vector search](#vector-search-find-roles-by-meaning)** &nbsp;·&nbsp; **[Run it locally](#run-it-locally)** &nbsp;·&nbsp; **[Read the docs](#dig-deeper)**

<img src="https://img.shields.io/badge/Next.js_16-0a0a0a?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16">
<img src="https://img.shields.io/badge/PostgreSQL_16-3b6b8f?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16">
<img src="https://img.shields.io/badge/pgvector-3b6b8f?style=flat-square" alt="pgvector">
<img src="https://img.shields.io/badge/AI_embeddings-MiniLM-d92d20?style=flat-square" alt="AI embeddings: MiniLM">
<img src="https://img.shields.io/badge/MongoDB_7-16a34a?style=flat-square&logo=mongodb&logoColor=white" alt="MongoDB 7">

</div>

## Watch it in under a minute

https://github.com/user-attachments/assets/40c468f8-4107-480c-b31a-7a132633e5c0

## What it does

InternTrack runs a college's internship season in one place. Students **search by meaning** and get ranked matches, recruiters hire, and the placement cell sets the rules. The rules live **inside the database**, so no screen or API can skip them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/features-dark.svg">
  <img src="docs/assets/features-light.svg" width="100%" alt="Vector search, safe offers, no clashes">
</picture>

| The problem | How InternTrack handles it |
|---|---|
| Keyword search misses good matches | **Vector search** compares meaning, using a pretrained AI model and pgvector |
| A student holds several offers and blocks others | Accepting one offer **withdraws the rest in the same transaction** |
| Two students race for the last seat | **Row locks** (`SELECT ... FOR UPDATE`) let only one succeed |
| Two recruiters book the same student at once | A **trigger** rejects overlapping interviews |
| Someone edits the history | Stage history and audit logs are **append-only** |

## Vector search: find roles by meaning

Students describe the work they want in their own words, and InternTrack finds the closest roles even when no keywords match. Vector search also powers recommendations, applicant ranking and "similar candidates".

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/vector-search-dark.svg">
  <img src="docs/assets/vector-search-light.svg" width="100%" alt="A sentence becomes 384 numbers, and pgvector finds the postings closest in meaning">
</picture>

1. **Understand:** [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), a pretrained AI model running inside the app, turns text into 384 numbers. No text goes to an outside AI service.
2. **Retrieve:** pgvector finds the nearest postings with an HNSW index, applying filters such as CGPA and department during the search.
3. **Combine:** search merges these with exact-word results (reciprocal rank fusion). Recommendations re-rank them: 60% skills, 40% meaning.

**Does it work?** How often the right posting came first in 30 test searches (`npm run eval:search`):

| Search method | Same words as the posting | Different words |
|---|---|---|
| Exact words (every word must match) | 8 of 8 | 1 of 22 |
| Old keyword vectors | 8 of 8 | 2 of 22 |
| **Vector search + exact words (used now)** | **8 of 8** | **20 of 22** |

The searches and the 40 sample postings were written for this project, so treat this as a small check, not a formal benchmark. On 20,000 synthetic vectors, the index cut a search from 10.2 ms to 1.1 ms and found 97% of the exact results (`npm run bench:vectors`).

**If the AI part fails, the app keeps working:**

| What fails | What happens |
|---|---|
| The model | Search uses exact words. Profiles and postings still save, and their vectors are rebuilt once the model is back. |
| Vector queries | Search uses exact words, and recommendations rank by skills alone. |

Student names are never part of a vector. Code: [`lib/embeddings.js`](lib/embeddings.js), [`lib/search.js`](lib/search.js), [`lib/embedding_store.js`](lib/embedding_store.js). Details: [NoSQL + vectors](docs/08_nosql_vector_implementation.md).

## Inside the app

<table>
  <tr>
    <td colspan="2"><img src="docs/assets/screen-search.png" alt="Searching postings by describing the work"><br><b>Student:</b> search in your own words</td>
  </tr>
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
- **pgvector** stores and searches the 384-number vectors right beside that data, so there is no separate vector database to keep in sync.
- **MongoDB** holds flexible data: resumes, interview feedback, reviews and notifications that expire on their own.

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

Open the **[demo](https://interntrack-sumukh.vercel.app)** and pick a role on the home page, or sign in with one of these sample accounts (password `password123`):

| Role | Email |
|---|---|
| Student | `sumukh.student@pes.edu` |
| Recruiter | `sarah.recruiter@google.com` |
| Placement cell | `admin@pes.edu` |

All people and postings in the demo are sample data.

## Run it locally

You need Node.js 22.24+ and Docker.

```bash
git clone https://github.com/Sumukh-2006/InternTrack.git
cd InternTrack
cp .env.example .env
npm install              # also downloads the 23 MB matching model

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

`npm run db:migrate` and `npm run db:seed` erase data, so both refuse to run on a remote database. To update a live one, use `node scripts/migrate.js --only=<file>` for each new migration, `npm run db:reembed` (recalculates every vector) and `npm run db:seed:mongo`, which keep what is there.

Before a live demo, `npm run demo:refresh` backs up the online databases to `~/InternTrack-backups` and resets them to fresh sample data. It reads `DATABASE_URL` and `MONGODB_URI` from `.env.live`, which is never committed.

The suite covers database constraints, triggers, two students racing for one seat, vector search and its fallbacks, MongoDB pipelines, login, and checks that one company can't touch another's data. It needs the databases running and seeded. See [`tests/`](tests) and the [recorded results](docs/12_testing_results.md).

</details>

<details>
<summary><b>Project layout</b></summary>

<br>

```text
app/       pages and 32 API routes (student, recruiter, admin)
lib/       database clients, login, embeddings, vector search, MongoDB pipelines
db/        SQL schema and migrations
scripts/   migrate, seed, search evaluation, trigger demos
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
<sub>Built by <b><a href="https://github.com/Sumukh-2006">Sumukh Shandilya</a></b> with <b><a href="https://github.com/SoumikSinha">Phant0m</a></b> (test suite and validation) · PES University · <a href="LICENSE">MIT licence</a></sub>
</div>
