import { cn } from "@/lib/utils";

/** Initials avatar. Remote profile images are not loaded, to avoid third-party requests. */
export function ContributorAvatar({ name, className }: { name: string; image?: string | null; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary",
        className,
      )}
    >
      {initials}
    </span>
  );
}
