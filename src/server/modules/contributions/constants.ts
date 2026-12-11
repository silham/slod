/** Enumerations shared by schemas (server) and forms (client). No imports: safe in client bundles. */

export const SUGGESTION_KINDS = ["INSTITUTION", "PUBLICATION", "DATASET"] as const;
export const INSTITUTION_TYPES = [
  "GOVERNMENT_MINISTRY",
  "GOVERNMENT_DEPARTMENT",
  "STATUTORY_BODY",
  "CENTRAL_BANK",
  "PROVINCIAL_COUNCIL",
  "LOCAL_AUTHORITY",
  "UNIVERSITY",
  "RESEARCH_INSTITUTE",
  "INTERNATIONAL_ORGANIZATION",
  "NON_GOVERNMENTAL_ORGANIZATION",
  "PRIVATE_SECTOR",
  "OTHER",
] as const;
export const PUBLICATION_TYPES = [
  "ANNUAL_REPORT",
  "STATISTICAL_BULLETIN",
  "CENSUS",
  "SURVEY_REPORT",
  "GAZETTE",
  "STATISTICAL_ABSTRACT",
  "DATASET",
  "WEB_PAGE",
  "OTHER",
] as const;

export const DATA_LANGUAGES = ["en", "si", "ta", "mul"] as const;
