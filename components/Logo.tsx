/**
 * The follium mark and wordmark.
 *
 * The mark below is a placeholder (a leaf, since "follium" is Latin for leaf and
 * for page). To use the real logo, replace the <svg> in LogoMark — or render an
 * <img src="/brand/logo.svg" …> there. Every place in the app takes it from
 * this file. The mark's colours come from the active theme, so it follows
 * all five of them.
 */

export const APP_NAME = "follium";

export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="var(--ink)" />
      <path d="M9 23C9 14.5 14.5 9 23 9c0 8.5-5.5 14-14 14Z" fill="var(--signal)" />
      <path d="M9 23 18 14" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-serif text-lg font-semibold tracking-tight ${className}`}>{APP_NAME}</span>;
}
