/** The compass and its needle. */
export function Needle({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" stroke="currentColor" strokeWidth="2" />
      <path d="M14 6 L17 14 L14 22 L11 14 Z" fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <Needle size={28} />
      <span>Boussole</span>
    </span>
  );
}
