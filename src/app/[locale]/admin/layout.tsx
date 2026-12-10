import type { Metadata } from "next";
import { Suspense } from "react";

/** Private workspace: never indexed, whatever an individual page sets. */
export const metadata: Metadata = { robots: { index: false, follow: false } };
import { AdminNav } from "@/components/admin/admin-nav";

/** Static shell: the navigation depends on the session, so it streams in. Every page checks access itself. */
export default function AdminLayout({ children }: LayoutProps<"/[locale]/admin">) {
  return (
    <div className="container-page py-10">
      <Suspense fallback={<div className="h-10 border-b" aria-hidden="true" />}>
        <AdminNav />
      </Suspense>
      <div className="mt-8">{children}</div>
    </div>
  );
}
