-- Notion visuals, written by `pnpm pack:load` with the owner role (#18, ADRs 0011, 0021).
-- Template JSON validated by the course pack schema; the app renders it, it never draws from free text.
-- A visual above hint level 0 is shown only once the effort gate unlocks that level (Phase 4).

CREATE TABLE notion_visuals (
  course_id      text NOT NULL,
  notion_id      text NOT NULL,
  position       smallint NOT NULL CHECK (position > 0),
  template       text NOT NULL CHECK (template IN ('step_stack', 'gauge')),
  min_hint_level smallint NOT NULL CHECK (min_hint_level BETWEEN 0 AND 3),
  chunk_ids      text[] NOT NULL CHECK (cardinality(chunk_ids) >= 1),
  visual         jsonb NOT NULL,
  PRIMARY KEY (course_id, notion_id, position),
  FOREIGN KEY (course_id, notion_id) REFERENCES notions (course_id, id) ON DELETE CASCADE
);

GRANT SELECT ON notion_visuals TO boussole_app;
