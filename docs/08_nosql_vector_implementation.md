# InternTrack — NoSQL & pgvector Implementation

**Course:** Database Management Systems (UE22CS341AA / UE23CS351AA) — Experiential Learning Level 3  
**Institution:** PES University, Department of Computer Science and Engineering  

---

## 1. MongoDB Architecture & Collections

InternTrack deploys MongoDB 7.0 for unstructured, polymorphic, and high-frequency document workloads.

```
                 +-----------------------------------------+
                 |            MONGODB 7.0 ENGINE           |
                 +-----------------------------------------+
                 |                                         |
                 |  resumes            posting_documents   |
                 |  (Polymorphic)      (Unstructured JDs)  |
                 |                                         |
                 |  interview_feedback experience_reviews  |
                 |  (Dynamic Rubrics)  (Culture Ratings)   |
                 |                                         |
                 |  notifications      activity_logs       |
                 |  (TTL 30-Day Auto)  (Telemetry Stream)  |
                 +-----------------------------------------+
```

### 1.1 Automated Lifecycle Management (TTL Index)
To prevent unconstrained storage growth from transactional alerts, MongoDB's native Time-To-Live background thread continuously removes expired documents:

```javascript
// Automatically clean notifications after 30 days (2,592,000 seconds)
await db.collection('notifications').createIndex(
  { created_at: 1 }, 
  { expireAfterSeconds: 2592000 }
);
```

---

## 2. Five Production MongoDB Aggregation Pipelines

All pipelines are implemented in `lib/aggregations.js` and exposed via API endpoints:

### Pipeline 1: Company Experiential Rating & Sentiment Metrics
Aggregates overall rating, work-life balance, learning curve, and stipend fairness across student reviews.
```javascript
async function getCompanyRatingStats() {
  const db = await getMongoDb();
  return db.collection('experience_reviews').aggregate([
    {
      $group: {
        _id: '$company_id',
        review_count: { $sum: 1 },
        avg_rating: { $avg: '$rating' },
        avg_wlb: { $avg: '$work_life_balance' },
        avg_learning: { $avg: '$learning_curve' },
        avg_stipend_fairness: { $avg: '$stipend_fairness' }
      }
    },
    {
      $project: {
        company_id: '$_id',
        review_count: 1,
        avg_rating: { $round: ['$avg_rating', 1] },
        avg_wlb: { $round: ['$avg_wlb', 1] },
        avg_learning: { $round: ['$avg_learning', 1] },
        avg_stipend_fairness: { $round: ['$avg_stipend_fairness', 1] },
        _id: 0
      }
    },
    { $sort: { avg_rating: -1 } }
  ]).toArray();
}
```

---

### Pipeline 2: Resume Extracted Skills Frequency
Deconstructs skills arrays across uploaded student resumes to identify the most prevalent candidate competencies.
```javascript
async function getResumeSkillsFrequency() {
  const db = await getMongoDb();
  return db.collection('resumes').aggregate([
    { $match: { is_active: true } },
    { $unwind: '$skills' },
    {
      $group: {
        _id: { $toLower: '$skills' },
        student_count: { $sum: 1 }
      }
    },
    { $sort: { student_count: -1 } },
    { $limit: 20 },
    {
      $project: {
        skill: '$_id',
        count: '$student_count',
        _id: 0
      }
    }
  ]).toArray();
}
```

---

### Pipeline 3: Multi-Criteria Dynamic Interview Rubrics Breakdown
Handles variable key-value rubric criteria across rounds using `$objectToArray` to unpack and average scores dynamically.
```javascript
async function getInterviewRubricStats() {
  const db = await getMongoDb();
  return db.collection('interview_feedback').aggregate([
    { $project: { rubric_array: { $objectToArray: '$rubric' }, recommendation: 1 } },
    { $unwind: '$rubric_array' },
    {
      $group: {
        _id: '$rubric_array.k',
        average_score: { $avg: '$rubric_array.v' },
        evaluations_count: { $sum: 1 }
      }
    },
    {
      $project: {
        dimension: '$_id',
        average_score: { $round: ['$average_score', 2] },
        evaluations_count: 1,
        _id: 0
      }
    },
    { $sort: { average_score: -1 } }
  ]).toArray();
}
```

---

### Pipeline 4: Student Portal Telemetry & Activity Heatmap
Analyzes user interactions by hour of day for server load balancing and placement cell scheduling.
```javascript
async function getActivityHeatmap() {
  const db = await getMongoDb();
  return db.collection('activity_logs').aggregate([
    {
      $group: {
        _id: { hour: { $hour: '$timestamp' }, action: '$action' },
        count: { $sum: 1 }
      }
    },
    { $sort: { '_id.hour': 1, count: -1 } },
    {
      $project: {
        hour: '$_id.hour',
        action: '$_id.action',
        count: 1,
        _id: 0
      }
    }
  ]).toArray();
}
```

---

### Pipeline 5: Experience Review Corporate Tag Breakdown
Extracts cultural keywords (e.g. `'Mentorship'`, `'Fast-Paced'`, `'PPO Offered'`) to build institutional sentiment clouds.
```javascript
async function getReviewTagsCloud() {
  const db = await getMongoDb();
  return db.collection('experience_reviews').aggregate([
    { $unwind: '$tags' },
    { $sortByCount: '$tags' },
    { $limit: 15 },
    {
      $project: {
        tag: '$_id',
        frequency: '$count',
        _id: 0
      }
    }
  ]).toArray();
}
```

---

## 3. High-Dimensional pgvector Semantic Retrieval

### 3.1 Embedding Model
Vectors come from `all-MiniLM-L6-v2`, a pretrained sentence embedding model with 384 outputs. `lib/embeddings.js` runs its 8-bit ONNX version inside the Node.js process, then averages the word vectors and scales the result to length 1. `scripts/download_model.js` pins the exact model version and checks every file's SHA-256.

- **Posting text:** title, skills, description. **Student text:** skills, description. Student names are excluded because they say nothing about fit and could bias matches.
- The model reads about 200 words, so the most important text comes first.
- Text with nothing to describe is stored as `NULL`, not as a made-up vector.
- After changing the model, run `npm run db:reembed`: vectors from different models cannot be compared.

`lib/keyword_embeddings.js` keeps the project's first method (keyword clusters and hashing) only as a baseline.

### 3.2 Hierarchical Navigable Small World (HNSW) Indexing
Rather than computing brute-force linear scans ($O(N)$), PostgreSQL constructs multi-layer proximity graphs:

```sql
CREATE INDEX idx_posting_embedding_hnsw 
ON internship_posting 
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

CREATE INDEX idx_student_embedding_hnsw 
ON student 
USING hnsw (profile_embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);
```
- `m = 16`: Number of bidirectional links established per vector node.
- `ef_construction = 64`: Search depth during index graph creation.

Measured locally with `npm run bench:vectors` (20,000 synthetic vectors, 10 nearest, median of 50 searches):

| Method | Time | Exact results found |
|---|---|---|
| No index | 10.2 ms | 100% |
| HNSW, `ef_search = 40` (default) | 1.1 ms | 97% |
| HNSW, `ef_search = 100` | 1.2 ms | 100% |

With only a few dozen postings PostgreSQL may skip the index, because reading every row is just as fast.

---

### 3.3 Recommendations: Retrieve, Then Re-rank
1. **Retrieve** the 100 eligible postings closest to the student's vector (`lib/search.js`). `hnsw.iterative_scan` (pgvector 0.8+) keeps reading the index until enough rows pass the filters.
2. **Re-rank** them with the hybrid score:

$$\text{Hybrid Score} = 0.60 \times \text{fn\_match\_score} + 0.40 \times \max(0, \text{cosine similarity}) \times 100$$

```sql
SET LOCAL hnsw.iterative_scan = strict_order;
SELECT p.posting_id, 1 - (p.embedding <=> $3::vector) AS similarity
FROM internship_posting p
WHERE p.embedding IS NOT NULL
  AND p.status = 'open' AND p.deadline > CURRENT_TIMESTAMP AND p.filled < p.openings
  AND p.min_cgpa <= $1
  AND (no department limit, or the student's department $2 is allowed)
ORDER BY p.embedding <=> $3::vector
LIMIT 100;
```

### 3.4 Search by Meaning
A search runs two queries: nearest vectors and full-text search. Reciprocal rank fusion merges them, scoring each posting $\sum 1 / (60 + \text{rank})$, so exact terms and meaning both count without comparing unrelated scores. The best 10 are shown. If nothing reaches a similarity of 0.2 and no words match, the page says there is no close match and shows the 3 nearest roles.

`npm run eval:search` compares the methods on 30 searches written for this project (8 using the posting's words, 22 using different words):

| Method | Different words: right posting first | In top 5 |
|---|---|---|
| Exact words (every word must match) | 1 / 22 | 1 / 22 |
| Old keyword vectors | 2 / 22 | 9 / 22 |
| MiniLM vectors | 20 / 22 | 21 / 22 |
| MiniLM + exact words (app) | 20 / 22 | 21 / 22 |

All four methods scored 8 / 8 when the search used the posting's own words. One search still fails: "keeping websites from going down at night" does not find the Site Reliability role.

### 3.5 When the AI Part Fails
| Failure | Behaviour |
|---|---|
| Model cannot load | Search uses exact words and says so. Profiles, resumes, registrations and postings still save; the row is marked `embedding_stale` (migration `008`). |
| Model works again | The next search by meaning rebuilds up to 20 marked students and 20 postings. `FOR UPDATE SKIP LOCKED` lets several requests share the work. |
| Vector queries fail | Search uses exact words. Recommendations rank by skills alone and say so. |

"Similar candidates" has no substitute and shows an error if vector queries fail. PostgreSQL itself is still required. `tests/workflow_fixes.test.js` checks both outages.
