-- Mastery quiz, written by `pnpm pack:load` with the owner role (#17, ADR 0012).
-- Questions and options are visible to students; the correct option and its explanation stay in
-- `solutions`, read by the harness role only, so grading never goes through the student-facing role.

CREATE TABLE quiz_questions (
  course_id text NOT NULL,
  id        text NOT NULL,
  notion_id text NOT NULL,
  position  smallint NOT NULL CHECK (position > 0),
  text      text NOT NULL,
  options   text[] NOT NULL CHECK (cardinality(options) >= 2),
  PRIMARY KEY (course_id, id),
  UNIQUE (course_id, notion_id, position),
  FOREIGN KEY (course_id, notion_id) REFERENCES notions (course_id, id) ON DELETE CASCADE
);

GRANT SELECT ON quiz_questions TO boussole_app;

CREATE TABLE solutions.quiz_answers (
  course_id   text NOT NULL,
  question_id text NOT NULL,
  correct     smallint NOT NULL CHECK (correct >= 0),
  why         text NOT NULL,
  PRIMARY KEY (course_id, question_id),
  FOREIGN KEY (course_id, question_id) REFERENCES quiz_questions (course_id, id) ON DELETE CASCADE
);
