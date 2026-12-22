import { readFileSync } from "node:fs";

/** The course ID the pilot pack loads, read from its notion map: the folder has another name. */
export function pilotCourseId(): string {
  const file = new URL("../../course-packs/agents-ia/notion-map.json", import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { course: { id: string } }).course.id;
}
