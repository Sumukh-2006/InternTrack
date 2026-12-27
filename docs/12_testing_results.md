# InternTrack — Automated Testing Results & Verification Report

**Course:** Database Management Systems (UE22CS341AA / UE23CS351AA) — Experiential Learning Level 3  
**Institution:** PES University, Department of Computer Science and Engineering  
**Test Harness:** Node.js Native Test Runner (`npm test`)  
**Status:** **120 / 120 PASSED** (27 December 2026)  

---

## 1. Test Execution Summary

| Suite | Tests | Covers |
|---|---|---|
| `tests/standalone_audit.test.js` | 65 | Login, embeddings, skill matching, file and SQL structure (no database needed) |
| `tests/interntrack.test.js` | 27 | Constraints, triggers, procedures, concurrency, pgvector, MongoDB pipelines |
| `tests/http_routes.test.js` | 13 | Input checks and company boundaries over HTTP |
| `tests/workflow_fixes.test.js` | 15 | Search by meaning, model and vector outages, withdrawal, posting skills, offer rules and expiry, recruiter approval, policies, MongoDB outage |

---

## 2. Detailed Verification Matrix

This section describes the core database tests.

### Group 1: Relational Schema & Integrity Constraints
- **Test 1.1 (`cgpa BETWEEN 0.00 AND 10.00`):**
  - Attempted inserting student with CGPA `11.50`.
  - Result: Rejected by database engine with error `violates check constraint "student_cgpa_check"`.
- **Test 1.2 (`UNIQUE(student_id, posting_id)`):**
  - Attempted creating duplicate application row for same student and posting.
  - Result: Rejected with error `violates unique constraint "uq_student_posting"`.
- **Test 1.3 (`filled_openings <= total_openings`):**
  - Attempted setting `filled_openings = 15` on posting with `total_openings = 10`.
  - Result: Rejected with error `violates check constraint "chk_posting_openings"`.
- **Test 1.4 (`app_user.email` regex):**
  - Attempted inserting malformed email `"not-an-email"`.
  - Result: Rejected with error `violates check constraint "chk_valid_email"`.

---

### Group 2: Database Triggers & In-Database Automation
- **Test 2.1 (`trg_history_immutable` on `application_stage_history`):**
  - Attempted executing `UPDATE application_stage_history SET notes = 'Hacked' WHERE history_id = 1`.
  - Result: Blocked with exception: `Audit Violation: Mutation or deletion of stage history and audit records is strictly prohibited by university policy.`
- **Test 2.2 (`trg_audit_immutable` on `audit_log`):**
  - Attempted executing `DELETE FROM audit_log WHERE log_id = 1`.
  - Result: Blocked with exception: `Audit Violation: Mutation or deletion of stage history and audit records is strictly prohibited by university policy.`
- **Test 2.3 (`trg_block_late_apply`):**
  - Attempted inserting application into a posting whose status is `'Closed'` and deadline is past.
  - Result: Blocked with exception: `Application Rejected: Internship posting 5 is not currently Active (Status: Closed)`.
- **Test 2.4 (`trg_interview_clash`):**
  - Attempted scheduling two interviews for the same student with overlapping timestamps `(10:00-11:00)` and `(10:30-11:30)`.
  - Result: Blocked with exception: `Schedule Conflict: Candidate has an existing interview scheduled during this time slot.`

---

### Group 3: Stored Procedures & Business Rule Automation
- **Test 3.1 (`sp_apply` CGPA Cutoff):**
  - Student with CGPA 7.60 applied to Google posting with cutoff 8.50.
  - Result: Rejected with exception: `Ineligible: Student CGPA (7.60) is below posting cutoff (8.50)`.
- **Test 3.2 (`sp_advance_stage` State Machine):**
  - Attempted jumping stage directly from `Applied` to `Accepted`.
  - Result: Rejected with exception: `Illegal stage transition: Cannot advance from Applied to Accepted directly.`
- **Test 3.3 (`sp_issue_offer`):**
  - Recruiter issued offer to shortlisted candidate.
  - Result: Successfully created `offer` row and advanced `application.current_stage` to `'Offered'`.
- **Test 3.4 (`sp_accept_offer` University Cascade Policy):**
  - Candidate with multiple active applications accepted an offer.
  - Result: Successfully transitioned application to `'Accepted'`, updated offer to `'accepted'`, incremented `filled`, and automatically cascaded all other active applications to `'Withdrawn'`, with single placement invariant enforced by partial unique index `uq_student_single_accepted_application`.

---

### Group 4: Concurrency & Pessimistic Row Locking
- **Test 4.1 (`SELECT ... FOR UPDATE` Quota Contention):**
  - Executed atomic acceptance on final available opening.
  - Result: Pessimistic lock verified that subsequent concurrent acceptance attempt failed with `Contention Exception: All openings for this posting have already been filled.`

---

### Group 5: pgvector Vector Distance Calculation
- **Test 5.1 (Cosine Distance `<=>`):**
  - Calculated cosine distance between student 384-d vector and posting 384-d vector in PostgreSQL.
  - Result: Verified similarity computation returned numeric score between 0.00% and 100.00%.

---

### Group 6: MongoDB Aggregations
- **Test 6.1 (`getCompanyRatingStats`):** Aggregated average rating, work-life balance, and stipend satisfaction across company reviews.
- **Test 6.2 (`getResumeSkillsFrequency`):** Aggregated top extracted candidate competencies.
- **Test 6.3 (`getInterviewRubricStats`):** Unpacked dynamic criteria scores using `$objectToArray` and computed dimension averages.

---

### Group 7: Security, Hashing, & RBAC
- **Test 7.1 (`bcrypt` Password Hashing):** Salt generation and password verification verified.
- **Test 7.2 (JWT Token Signing & RBAC):** Token issuance, role payload verification (`student`, `recruiter`, `admin`), and rejection of expired/tampered tokens verified.
