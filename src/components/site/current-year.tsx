import { cacheLife } from "next/cache";

/**
 * The current year, cached for a day. Reading the clock directly during a
 * Cache Components prerender is not allowed; a cached scope gives it a lifetime.
 */
export async function CurrentYear({ render }: { render: (year: number) => string }) {
  const year = await getYear();
  return <>{render(year)}</>;
}

async function getYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}
