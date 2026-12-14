-- Answer keys, written hints and feedback, written by `pnpm pack:load` with the owner role (#16).
-- Fits the 0001 tables to the course pack schemas: each row belongs to an exercise or a misconception
-- and goes when it goes. Still read by the harness role only (ADR 0010).

ALTER TABLE solutions.answer_keys
  ADD CHECK (check_type IN ('exact', 'set', 'ordered_list', 'numeric', 'json_schema', 'per_item', 'rubric')),
  ADD FOREIGN KEY (course_id, exercise_id) REFERENCES exercises (course_id, id) ON DELETE CASCADE;

ALTER TABLE solutions.written_hints
  ADD FOREIGN KEY (course_id, exercise_id) REFERENCES exercises (course_id, id) ON DELETE CASCADE;

ALTER TABLE solutions.feedback
  ADD COLUMN notion_id text NOT NULL,
  ALTER COLUMN patterns DROP DEFAULT,
  ADD FOREIGN KEY (course_id, misconception_id) REFERENCES misconceptions (course_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (course_id, notion_id) REFERENCES notions (course_id, id) ON DELETE CASCADE;
