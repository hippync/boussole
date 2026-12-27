import { TEXTS } from "../pages/quiz-texts.ts";
import { allKnown, type Status } from "../quiz-status.ts";
import "./ProgressSegments.css";

/**
 * Where the student is: one segment per notion or exercise, the current one filled. `label` says it in words.
 * `statuses`, for notions: the quiz result of each, in order, also counted in the accessible name. Left out while one is
 * unknown.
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
  const known = statuses && allKnown(statuses);
  return (
    <div className="progress" role="img" aria-label={known ? `${label}. ${TEXTS.counts(known)}` : label}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i + 1 === current ? "current" : (known?.[i] ?? "")} />
      ))}
    </div>
  );
}
