/** Stand-in until #82's component is on main. */
export function ProgressSegments({ label }: { current: number; total: number; label: string }) {
  return <p>{label}</p>;
}
