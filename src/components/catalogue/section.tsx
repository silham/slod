import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export function Section({
  id,
  title,
  description,
  action,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: string;
  action?: { href: string; label: string };
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className={cn("py-10", className)}>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b pb-3">
        <div>
          <h2 id={`${id}-heading`} className="heading-serif text-2xl">
            {title}
          </h2>
          {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action ? (
          <Link href={action.href} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            {action.label}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="border-b">
      <div className="container-page pt-8 pb-7">
        {children}
        <h1 className="heading-serif text-3xl sm:text-4xl">{title}</h1>
        {description ? <p className="mt-3 max-w-3xl text-muted-foreground">{description}</p> : null}
      </div>
    </div>
  );
}
