import { Markdown } from "@/components/catalogue/markdown";
import { PageHeader } from "@/components/catalogue/section";
import type { ContentPage } from "@/server/modules/content/pages";

/** Layout for SLOD's own long-form pages (about, methodology, policies). */
export function ContentPageView({
  page,
  notice,
  breadcrumb,
  aside,
}: {
  page: ContentPage;
  notice?: string;
  breadcrumb?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  // The summary paragraph is shown in the header, so drop it from the body.
  const body = page.summary ? page.body.slice(page.body.indexOf("\n\n") + 2 || page.body.length) : page.body;
  return (
    <>
      <PageHeader title={page.title} description={page.summary ?? undefined}>
        {breadcrumb}
      </PageHeader>
      <div className="container-page grid gap-10 py-10 lg:grid-cols-[minmax(0,48rem)_1fr]">
        <article>
          {notice ? (
            <p role="note" className="mb-8 rounded-md border border-warning/30 bg-warning-surface p-4 text-sm text-warning">
              {notice}
            </p>
          ) : null}
          <Markdown variant="editorial" className="[&>h2:first-child]:mt-0">
            {body}
          </Markdown>
        </article>
        {aside ? <aside>{aside}</aside> : null}
      </div>
    </>
  );
}
