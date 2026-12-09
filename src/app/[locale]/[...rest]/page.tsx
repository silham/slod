import { notFound } from "next/navigation";

export const instant = false;

/** Unknown paths under a locale render the localized not-found page. */
export default function CatchAll(): never {
  notFound();
}
