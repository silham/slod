import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Plain GET form to /datasets — works without JavaScript and produces a
 * shareable URL. `action` must be the locale-aware datasets path.
 */
export function SearchForm({
  action,
  label,
  placeholder,
  submitLabel,
  defaultValue,
  size = "default",
  hiddenParams = {},
}: {
  action: string;
  label: string;
  placeholder: string;
  submitLabel: string;
  defaultValue?: string;
  size?: "default" | "lg";
  hiddenParams?: Record<string, string | undefined>;
}) {
  return (
    <form action={action} method="get" role="search" className="flex w-full">
      {Object.entries(hiddenParams).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor={`search-${size}`} className="sr-only">
        {label}
      </label>
      <div className="relative flex-1">
        <Search
          className={cn(
            "pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground",
            size === "lg" ? "size-5" : "size-4",
          )}
          aria-hidden="true"
        />
        <input
          id={`search-${size}`}
          type="search"
          name="q"
          defaultValue={defaultValue}
          placeholder={placeholder}
          maxLength={200}
          autoComplete="off"
          className={cn(
            "w-full rounded-l-md border border-r-0 border-input bg-card pr-3 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40",
            size === "lg" ? "h-12 pl-11 text-base" : "h-10 pl-9 text-sm",
          )}
        />
      </div>
      <button
        type="submit"
        className={cn(
          "rounded-r-md border border-primary bg-primary font-medium text-primary-foreground hover:border-brand hover:bg-brand dark:hover:bg-primary/85",
          size === "lg" ? "h-12 px-6" : "h-10 px-4 text-sm",
        )}
      >
        {submitLabel}
      </button>
    </form>
  );
}
