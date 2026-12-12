import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

const components: Components = {
  // Contributor content must not create a second <h1>; shift headings down.
  h1: ({ children }) => <h3 className="mt-6 text-lg font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-6 text-lg font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-5 font-semibold">{children}</h4>,
  h4: ({ children }) => <h5 className="mt-4 font-semibold">{children}</h5>,
  p: ({ children }) => <p className="mt-3 first:mt-0">{children}</p>,
  ul: ({ children }) => <ul className="mt-3 list-disc space-y-1 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="mt-3 list-decimal space-y-1 pl-6">{children}</ol>,
  a: ({ href, children }) => {
    const external = typeof href === "string" && /^https?:\/\//.test(href);
    return (
      <a
        href={href}
        className="font-medium text-primary underline"
        {...(external ? { rel: "nofollow ugc noopener noreferrer", target: "_blank" } : {})}
      >
        {children}
      </a>
    );
  },
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>,
  blockquote: ({ children }) => <blockquote className="mt-3 border-l-4 pl-4 text-muted-foreground">{children}</blockquote>,
  table: ({ children }) => (
    // Focusable so keyboard users can scroll wide tables.
    <div className="mt-3 overflow-x-auto" tabIndex={0}>
      <table className="w-full text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b px-2 py-1 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b px-2 py-1">{children}</td>,
  img: () => null, // no remote images from contributor content
};

/** An anchor for a heading made only of text, so pages can link to a section ("#submitting-datasets"). */
function headingId(children: React.ReactNode): string | undefined {
  if (typeof children !== "string") return undefined;
  return (
    children
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || undefined
  );
}

/** SLOD's own editorial pages: real document outline, followed links. */
const editorialComponents: Components = {
  ...components,
  h1: ({ children }) => <h2 className="heading-serif mt-10 text-3xl">{children}</h2>,
  h2: ({ children }) => (
    <h2 id={headingId(children)} className="heading-serif mt-10 scroll-mt-24 text-2xl">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 id={headingId(children)} className="mt-6 scroll-mt-24 text-lg font-semibold">
      {children}
    </h3>
  ),
  a: ({ href, children }) => {
    const external = typeof href === "string" && /^https?:\/\//.test(href);
    return (
      <a href={href} className="font-medium text-primary underline" {...(external ? { rel: "noopener noreferrer", target: "_blank" } : {})}>
        {children}
      </a>
    );
  },
};

/**
 * Render Markdown safely: raw HTML is not rendered, images are dropped.
 * `contributor` (default) shifts headings below the page outline and marks
 * external links nofollow/ugc; `editorial` is for SLOD's own content pages.
 */
export function Markdown({
  children,
  className,
  variant = "contributor",
}: {
  children: string;
  className?: string;
  variant?: "contributor" | "editorial";
}) {
  return (
    <div className={cn("text-[15px] leading-7", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={variant === "editorial" ? editorialComponents : components} skipHtml>
        {children}
      </ReactMarkdown>
    </div>
  );
}
