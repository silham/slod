# SLOD Design Handover

## Objective

Redesign SLOD (Sri Lanka Open Data Directory) as a credible,
independent, research-oriented open data portal---not a generic SaaS
landing page.

Prioritize dataset discovery, transparency, provenance, and usability.
Do not imply that SLOD is government-operated or government-endorsed.

## Design Direction

Use an **editorial + institutional + data-centric** visual language,
taking inspiration from established open-data portals and research
repositories.

-   Content-first layouts; datasets are the primary focus.
-   Restrained, accessible styling with clear information hierarchy.
-   Avoid oversized gradient heroes, excessive whitespace, repetitive
    rounded cards, and bright SaaS-style buttons.
-   Use cards only when they help group meaningful information.
-   Keep the interface responsive and accessible.

## Visual System

### Colours

-   Deep forest: `#173D2C`
-   Institutional green: `#28734B`
-   Soft sage: `#E8EFE8`
-   Paper background: `#F7F8F5`
-   Charcoal text: `#202B25`
-   Muted gold accent: `#D5A84C`

Create a complementary dark theme rather than simply inverting the light
theme:

-   Background: `#101A15`
-   Surface: `#18251D`
-   Border: `#2A3A30`
-   Text: `#E5EDE7`
-   Primary: `#4CBF7B`

### Typography

-   Headings: Source Serif 4 or Newsreader.
-   Body: Inter.
-   Metadata and technical values: IBM Plex Mono.

### Components

-   Use mostly 4--8px corner radii.
-   Prefer subtle borders over shadows.
-   Use restrained, functional line icons.
-   Keep buttons rectangular and understated.
-   Ensure strong contrast and consistent spacing in both themes.

## Public Website

### Navigation

Use a compact institutional header with the SLOD identity and these
primary links:

-   Datasets
-   Categories
-   Sources
-   About
-   Contribute data

Keep authentication and account actions secondary. A theme toggle may
remain.

### Homepage

Use this content order:

1.  Compact introduction with the heading **"Explore Sri Lanka through
    data."**, a short explanation, prominent dataset search, and popular
    search topics.
2.  Recently added datasets.
3.  Browse by category, showing dataset counts in a compact
    directory-style layout.
4.  Explore data sources and institutions.
5.  Featured datasets or collections.
6.  A concise contribution call to action.
7.  Institutional footer with About, methodology, review policy,
    contact, and terms.

Move platform statistics out of oversized cards. If retained, show them
as a compact catalogue summary.

### Dataset Catalogue

Make the catalogue usable without signing in. Provide clear search and
filters for:

-   Category
-   Source institution or contributor
-   File format
-   License
-   Verification/review status
-   Update date

Show useful metadata in each result, including title, description,
publisher, category, format, update date, and status.

### Dataset Detail Page

Treat each dataset as a first-class resource. Include:

-   Title, description, publisher, and review status
-   Download or external source links
-   Available formats
-   Dataset preview where possible
-   Geographic and temporal coverage
-   License and reuse conditions
-   Methodology and provenance
-   Last updated date and version history
-   Citation instructions
-   Related datasets and report-an-issue action

Clearly distinguish **community-submitted**, **metadata-reviewed**, and
**data-validated** records. Do not imply that metadata review means the
underlying data has been validated.

## Contributor Dashboard

Redesign the dashboard as a publishing workspace, not a generic account
page.

Include:

-   Overview of published datasets, submissions under review, and drafts
-   My datasets
-   Submissions and review feedback
-   Organizations or institutional affiliations
-   Contributor profile and public profile link

Make submission progress understandable, with clear states such as
Submitted, Automated checks, Manual review, Published, and Revisions
required. Use the actual application workflow and statuses where they
differ.

## Implementation Guidance

1.  Establish shared design tokens and reusable components first.
2.  Redesign the public catalogue, search, filters, and dataset detail
    pages.
3.  Apply the same design system to the contributor dashboard and
    submission flow.
4.  Update the admin/moderation interface consistently.

Preserve existing business logic, database schema, authentication, and
submission functionality unless a specific requirement makes a change
necessary. Use real application data; do not add fictional datasets,
institutions, metrics, or verification claims.

## Quality Bar

The finished product should feel like a trustworthy public data
directory used by researchers, analysts, journalists, students, and
developers. Dataset information, source attribution, licensing,
provenance, and review status must be easier to find than promotional
content.
