-- Phase 1: roles, public schema for accounts, solutions schema behind its own role (ADRs 0010, 0015).
-- Roles are cluster-wide. Passwords are set by the migration runner from the environment.

CREATE EXTENSION IF NOT EXISTS vector;

DO $$
BEGIN
  -- Student-facing API: public schema only.
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'boussole_app') THEN
    CREATE ROLE boussole_app LOGIN;
  END IF;
  -- Answer checker, effort gate, diagnosis, validator: public schema plus read access to solutions.
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'boussole_harness') THEN
    CREATE ROLE boussole_harness LOGIN;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO boussole_app, boussole_harness;

-- Accounts: invited only (ROADMAP, the shed).

CREATE TABLE courses (
  id         text PRIMARY KEY,
  title      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE enrollments (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  course_id  text NOT NULL REFERENCES courses (id),
  role       text NOT NULL CHECK (role IN ('student', 'prof')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);

CREATE TABLE invitations (
  token_hash  text PRIMARY KEY,
  email       text NOT NULL CHECK (email = lower(email)),
  course_id   text NOT NULL REFERENCES courses (id),
  role        text NOT NULL CHECK (role IN ('student', 'prof')),
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz
);

-- The session carries the course: routes read course_id and role from here, never from the request.
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL,
  course_id  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (user_id, course_id) REFERENCES enrollments (user_id, course_id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO boussole_app, boussole_harness;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO boussole_app, boussole_harness;

-- Solutions: answer keys, written hints, feedback. Loaded by the owner role (Phase 2), read by the harness role only.

CREATE SCHEMA solutions;
REVOKE ALL ON SCHEMA solutions FROM PUBLIC;
GRANT USAGE ON SCHEMA solutions TO boussole_harness;

CREATE TABLE solutions.answer_keys (
  course_id   text NOT NULL REFERENCES courses (id),
  exercise_id text NOT NULL,
  check_type  text NOT NULL,
  answer      jsonb NOT NULL,
  PRIMARY KEY (course_id, exercise_id)
);

CREATE TABLE solutions.written_hints (
  course_id   text NOT NULL REFERENCES courses (id),
  exercise_id text NOT NULL,
  level       smallint NOT NULL CHECK (level BETWEEN 1 AND 3),
  body        text NOT NULL,
  PRIMARY KEY (course_id, exercise_id, level)
);

CREATE TABLE solutions.feedback (
  course_id        text NOT NULL REFERENCES courses (id),
  misconception_id text NOT NULL,
  body             text NOT NULL,
  patterns         jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (course_id, misconception_id)
);

GRANT SELECT ON ALL TABLES IN SCHEMA solutions TO boussole_harness;
ALTER DEFAULT PRIVILEGES IN SCHEMA solutions GRANT SELECT ON TABLES TO boussole_harness;
