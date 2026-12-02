import { cn } from '@/lib/utils';

/**
 * Institutional logo PLACEHOLDER. Replace with the approved Debre Berhan Polytechnic College
 * logo by uploading it in System settings (college.logoPath) once it is provided.
 */
export function LogoMark({ className, logoUrl }: { className?: string; logoUrl?: string | null }) {
  if (logoUrl) return <img src={logoUrl} alt="College logo" className={cn('size-9 rounded-lg bg-white object-contain p-0.5', className)} />;
  return (
    <div
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border border-accent-gold/60 bg-primary text-accent-gold', className)}
      aria-label="DBPTC logo placeholder"
      role="img"
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
        <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" opacity="0.95" />
        <path d="M14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 17.5h2.5V20H14zM17.5 14H20v2.5h-2.5z" />
      </svg>
    </div>
  );
}
