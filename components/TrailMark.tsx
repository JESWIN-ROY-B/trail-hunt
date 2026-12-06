export function TrailMark({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" fill="none" className={className}>
      <path d="M20 3C11.2 3 5 10 5 18.4c0 9.2 12 17.7 14.3 19.3a1.2 1.2 0 0 0 1.4 0C23 36 35 27.6 35 18.4 35 10 28.8 3 20 3Z" fill="currentColor" />
      <path d="M13.2 23.6c4.7-.2 9-2.4 12.7-7.4 1.2 6.8-2.4 11.2-7.9 11.2-2.2 0-3.8-1.2-4.8-3.8Z" fill="#F5F1E6" />
      <path d="M13.5 28.3c2-4.2 4.7-7.6 8.7-10.5" stroke="#F5F1E6" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
