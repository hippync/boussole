-- Traces: the log of one student turn, one row per turn (#45, docs/ARCHITECTURE.md, the student turn, step 9).
-- No free-text column: the student text and the reply are never stored, only what the guard flagged, IDs,
-- verdicts and counts. A visual is stored by template name, since "answer vs expected" holds the key.
-- No foreign key on exercise or notion: `pnpm pack:load` replaces them, and the log must outlive a reload.
-- Closed to the app role (migration 0002). Written by the harness role, which may only add and read.

CREATE TABLE traces (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  course_id        text NOT NULL REFERENCES courses (id),
  exercise_id      text,
  notion_id        text,
  action           text NOT NULL CHECK (action IN ('submit_attempt', 'ask_hint', 'free_text')),
  steps            text[] NOT NULL,
  chunk_ids        text[] NOT NULL DEFAULT '{}',
  -- NULL when the turn made no model call.
  prompt_version   text,
  model            text,
  hint_level       smallint NOT NULL CHECK (hint_level BETWEEN 0 AND 3),
  answer_check     text CHECK (answer_check IN ('correct', 'wrong', 'not_checked')),
  misconception_id text,
  -- Names of the validator checks that failed, never the reply.
  validator_failed text[] NOT NULL DEFAULT '{}',
  fallback         boolean NOT NULL DEFAULT false,
  refusal          boolean NOT NULL DEFAULT false,
  grounded         boolean,
  -- The input guard's flags (#44), never the text.
  injection        text[] NOT NULL DEFAULT '{}',
  graded_work      text CHECK (graded_work IN ('listed', 'request')),
  personal_info    int NOT NULL DEFAULT 0 CHECK (personal_info >= 0),
  visual_template  text,
  llm_calls        smallint NOT NULL CHECK (llm_calls >= 0),
  zero_llm         boolean GENERATED ALWAYS AS (llm_calls = 0) STORED,
  tokens           int NOT NULL CHECK (tokens >= 0),
  latency_ms       int NOT NULL CHECK (latency_ms >= 0)
);

CREATE INDEX traces_course_created_idx ON traces (course_id, created_at);

-- The harness role gets SELECT, INSERT, UPDATE and DELETE from the 0001 default privileges. A log is not
-- rewritten: rows go only with their student or course.
REVOKE UPDATE, DELETE ON traces FROM boussole_harness;
