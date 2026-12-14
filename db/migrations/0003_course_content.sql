-- Course content from a course pack, written by `pnpm pack:load` with the owner role (#15).
-- Visible to students, so granted to the app role. Answers, hints and feedback stay in `solutions`.

CREATE TABLE notions (
  course_id      text NOT NULL REFERENCES courses (id),
  id             text NOT NULL,
  title          text NOT NULL,
  source         text NOT NULL CHECK (source IN ('prof', 'hors_cours', 'perso')),
  prerequisites  text[] NOT NULL,
  misconceptions text[] NOT NULL,
  visual         text,
  PRIMARY KEY (course_id, id)
);

CREATE TABLE misconceptions (
  course_id text NOT NULL REFERENCES courses (id),
  id        text NOT NULL,
  label     text NOT NULL,
  PRIMARY KEY (course_id, id)
);

CREATE TABLE exercises (
  course_id      text NOT NULL,
  id             text NOT NULL,
  notion_id      text NOT NULL,
  check_type     text NOT NULL
    CHECK (check_type IN ('exact', 'set', 'ordered_list', 'numeric', 'json_schema', 'per_item', 'rubric')),
  misconceptions text[] NOT NULL,
  max_checks     int NOT NULL CHECK (max_checks > 0),
  source         text NOT NULL CHECK (source IN ('prof', 'hors_cours', 'perso')),
  PRIMARY KEY (course_id, id),
  FOREIGN KEY (course_id, notion_id) REFERENCES notions (course_id, id) ON DELETE CASCADE
);

-- One teaching move each (docs/ARCHITECTURE.md). Titan Text Embeddings V2, 1024 dimensions (ADR 0022).
CREATE TABLE chunks (
  course_id        text NOT NULL,
  id               text NOT NULL,
  notion_id        text NOT NULL,
  type             text NOT NULL CHECK (type IN ('definition', 'mechanism', 'contrast', 'background', 'example',
                                                  'summary', 'rationale', 'procedure', 'pitfall', 'exercise')),
  source           text NOT NULL CHECK (source IN ('prof', 'hors_cours', 'perso')),
  section          text NOT NULL,
  misconception_id text,
  text             text NOT NULL,
  embedding        vector(1024) NOT NULL,
  PRIMARY KEY (course_id, id),
  FOREIGN KEY (course_id, notion_id) REFERENCES notions (course_id, id) ON DELETE CASCADE
);

GRANT SELECT ON notions, misconceptions, exercises, chunks TO boussole_app;
