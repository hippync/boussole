-- Mastery quiz results: one row per submission, graded by code (#81, ADR 0012).
-- The lowest id of a student on a notion is the pilot's measure: later ones come after the correction was shown.
-- The highest id gives the notion's status.
-- No foreign key on notion or question: `pnpm pack:load` replaces them, and results must outlive a reload.

CREATE TABLE quiz_submissions (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  course_id    text NOT NULL REFERENCES courses (id),
  notion_id    text NOT NULL,
  -- Per question: question_id, question, choice, option, result. The texts are kept because a reload can reword
  -- them. A null choice is "Je ne sais pas".
  answers      jsonb NOT NULL,
  score        smallint NOT NULL CHECK (score >= 0),
  total        smallint NOT NULL CHECK (total > 0),
  mastered     boolean GENERATED ALWAYS AS (score = total) STORED,
  CHECK (score <= total)
);

CREATE INDEX quiz_submissions_student_idx ON quiz_submissions (user_id, course_id, notion_id, id);

-- Closed to the app role (migration 0002): a "right" answer shows the correct option. The harness role gets
-- SELECT, INSERT, UPDATE and DELETE from the 0001 default privileges. A result is not rewritten: rows go only
-- with their student.
REVOKE UPDATE, DELETE ON quiz_submissions FROM boussole_harness;
