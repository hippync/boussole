-- Password reset links made by the owner with `pnpm reset-password` (#93, docs/SECURITY.md).
-- One row per account, so a new link replaces the earlier one. The row is deleted when the link is used.

CREATE TABLE password_resets (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);

-- The API can use a link, never make one or make one last longer.
GRANT SELECT, DELETE ON password_resets TO boussole_app;
-- The harness role has no use for it; the 0001 default privileges would open it.
REVOKE ALL ON password_resets FROM boussole_harness;
