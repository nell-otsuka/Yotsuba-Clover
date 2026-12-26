/** The letters of AniList, drawn like the Lucide icons next to it. */
export function AniListIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="m6.5 16 3.2-8 3.2 8" />
      <path d="M7.7 13.4h4" />
      <path d="M15 8v8h2.5" />
    </svg>
  );
}
