# Data methodology

This page explains how SLOD reviews, validates and documents datasets, and what each verification level means.

## Review before publication

Every submission is reviewed by a person before it appears in the public catalogue. Reviewers check:

1. Relevance to Sri Lanka.
2. The dataset title and description.
3. Contributor attribution.
4. Identification of the original source.
5. Redistribution and licensing conditions.
6. Methodology documentation.
7. Dataset structure.
8. Potentially misleading claims.
9. Duplicate catalogue entries.
10. Sensitive or personal information.

Reviewers record a decision and an explanation for every submission. A submission can be approved, rejected or returned to the contributor for changes.

## Verification levels

| Level               | What it means                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| Community submitted | Published after a basic review. Metadata is as provided by the contributor.                         |
| Metadata reviewed   | A reviewer has checked the metadata, sources and licensing information in detail.                   |
| Data validated      | Automated checks have been run on the data files and the results are published on the dataset page. |

Verification levels describe SLOD's own checks. They are not a government certification, and they do not guarantee that a dataset is complete or error-free.

## Automated validation

Where files are available, SLOD's validator checks file integrity and readability, schema consistency, column types, missing values, duplicate records, date validity, numeric anomalies, encoding problems, the availability of the repository and source links, metadata completeness and licence information.

Each validation run records when it ran, the validator version, which checks passed, which produced warnings and which failed. Runs are repeatable. A failed optional check does not by itself prevent publication; it is shown in the dataset's quality report so users can judge for themselves.

## Provenance

Datasets derived from official publications should cite the institution, the publication and, where possible, the page and table the figures were taken from. SLOD links to the original publication rather than copying it.

## Licensing

Publicly accessible information is not automatically free to reuse. SLOD records the licence or reuse conditions a contributor provides and never assigns an open licence on a contributor's behalf. Where conditions are unknown, the dataset page says so. See the [Licensing and Attribution Policy](/policies/licensing).

## Availability monitoring

Datasets usually remain hosted elsewhere. SLOD periodically checks that repository and download links still work and shows the last check result next to each file. A failed check never removes a dataset page: the metadata and provenance remain available even if the files move.
