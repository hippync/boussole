import { TEXTS } from "../pages/quiz-texts.ts";
import type { Status } from "../quiz-status.ts";
import "./ProgressSegments.css";

/**
 * Where the student is: one segment per notion or exercise, the current one filled. `label` says it in words.
 * `statuses`, for notions: the quiz result of each, in order, counted in words below. Left out while one is unknown.
 */
export function ProgressSegments({
  current,
  total,
  label,
  statuses,
}: {
  current: number;
  total: number;
  label: string;
  statuses?: (Status | undefined)[];
}) {
  const known = statuses?.every((s) => s !== undefined) ? statuses : null;
  const count = (status: Status) => known?.filter((s) => s === status).length ?? 0;
  return (
    <>
      <div className="progress" role="img" aria-label={label}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i + 1 === current ? "current" : (known?.[i] ?? "")} />
        ))}
      </div>
      {known && (
        <p className="counts">{TEXTS.counts(count("mastered"), count("not_mastered"), count("not_taken"))}</p>
      )}
    </>
  );
}
