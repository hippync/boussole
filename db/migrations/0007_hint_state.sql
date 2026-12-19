-- Hint state: the hint ladder of one student on one exercise (#38, ADR 0005).
-- Keyed by student × exercise only, so a new session or a mode switch finds the same row. No row means zeros.
-- Written by the harness role; the app role may only read it (ADR 0010, migration 0002).

CREATE TABLE hint_state (
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  course_id    text NOT NULL,
  exercise_id  text NOT NULL,
  hint_level   smallint NOT NULL DEFAULT 0 CHECK (hint_level BETWEEN 0 AND 3),
  -- Real attempts only: those the attempt quality check accepted.
  attempts     int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  checks_used  int NOT NULL DEFAULT 0 CHECK (checks_used >= 0),
  last_hint_at timestamptz,
  -- Cumulative over the whole conversation (docs/SECURITY.md).
  leak_score   double precision NOT NULL DEFAULT 0 CHECK (leak_score >= 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id, exercise_id),
  FOREIGN KEY (course_id, exercise_id) REFERENCES exercises (course_id, id) ON DELETE CASCADE
);

GRANT SELECT ON hint_state TO boussole_app;
-- The harness role gets SELECT, INSERT and UPDATE from the 0001 default privileges. Without DELETE, no
-- harness code can drop a ladder; rows go only with their student or exercise.
REVOKE DELETE ON hint_state FROM boussole_harness;
