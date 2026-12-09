import { notFound } from "next/navigation";

/**
 * Proxy rewrites unknown or archived record URLs here. The notFound() runs
 * during the build-time prerender, so the output is a static, fully rendered
 * not-found page served with a real 404 status (a request-time notFound()
 * under Cache Components can only produce a 200 with noindex).
 */
export default function MissingPage(): never {
  notFound();
}
