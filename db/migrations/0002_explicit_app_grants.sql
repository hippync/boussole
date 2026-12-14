-- New public tables (traces, validator data...) stay closed to the student-facing role (ADRs 0010, 0017).
-- Applies to tables created by the role that runs migrations, which creates every table.
-- Each migration that adds a table the API needs grants it to boussole_app explicitly.
-- Tables from 0001 keep the grants given there.

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM boussole_app;
