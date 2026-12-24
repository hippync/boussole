import "./ProgressSegments.css";

/** Where the student is: one segment per notion or exercise, the current one filled. `label` says it in words. */
export function ProgressSegments({
  current,
  total,
  label,
}: {
  current: number;
  total: number;
  label: string;
}) {
  return (
    <div className="progress" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i + 1 === current ? "current" : ""} />
      ))}
    </div>
  );
}
