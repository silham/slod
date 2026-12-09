/**
 * Dataset citations (spec §6.3). Pure functions so they can be unit tested
 * and reused by the API.
 */

export type CitationInput = {
  slug: string;
  title: string;
  version: string;
  /** Who created the dataset (creator name, or the contributor's display name). */
  authors: string[];
  /** Year the dataset was published on SLOD. */
  year: number;
  url: string;
  publisherName: string;
  /** Original source institutions, for attribution. */
  sourceNames?: string[];
};

export function plainTextCitation(c: CitationInput, labels: { datasetLabel: string }): string {
  const authors = formatAuthorList(c.authors);
  const sources = c.sourceNames?.length ? ` Derived from: ${c.sourceNames.join("; ")}.` : "";
  return `${authors} (${c.year}). ${c.title} (Version ${c.version}) [${labels.datasetLabel}]. ${c.publisherName}. ${c.url}${sources}`;
}

export function bibtexCitation(c: CitationInput): string {
  const key = `slod_${c.slug.replace(/[^a-z0-9]+/gi, "_")}_${c.year}`;
  const fields: [string, string][] = [
    ["title", `{${escapeBibtex(c.title)}}`],
    ["author", `{${c.authors.map(escapeBibtex).join(" and ")}}`],
    ["year", `{${c.year}}`],
    ["version", `{${escapeBibtex(c.version)}}`],
    ["publisher", `{${escapeBibtex(c.publisherName)}}`],
    ["url", `{${c.url}}`],
  ];
  if (c.sourceNames?.length) {
    fields.push(["note", `{Derived from: ${escapeBibtex(c.sourceNames.join("; "))}}`]);
  }
  return `@misc{${key},\n${fields.map(([k, v]) => `  ${k} = ${v}`).join(",\n")}\n}`;
}

function formatAuthorList(authors: string[]): string {
  if (authors.length === 0) return "Anonymous";
  if (authors.length === 1) return authors[0];
  return `${authors.slice(0, -1).join(", ")} & ${authors[authors.length - 1]}`;
}

/** Escape BibTeX special characters. Organisation names are brace-protected by the caller. */
export function escapeBibtex(s: string): string {
  return s.replace(/[\\{}&%$#_^~]/g, (ch) => {
    switch (ch) {
      case "\\":
        return "\\textbackslash{}";
      case "~":
        return "\\textasciitilde{}";
      case "^":
        return "\\textasciicircum{}";
      default:
        return `\\${ch}`;
    }
  });
}
