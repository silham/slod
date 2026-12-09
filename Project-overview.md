# SLOD — Sri Lanka Open Data Directory
## Website Implementation Specification

**Version:** 1.0  
**Status:** Finalized — Ready for Development  
**Domain:** slod.org  
**Product:** Sri Lanka Open Data Directory

---

# 1. Project Overview

## 1.1 Vision

SLOD (Sri Lanka Open Data Directory) is an independent, community-driven platform designed to make Sri Lankan datasets discoverable, accessible, documented and reusable.

The platform aggregates datasets from government institutions, independent researchers, developers, universities and other contributors.

SLOD acts as a centralized discovery, metadata, provenance and quality-assurance layer while allowing datasets to remain hosted on their original platforms.

## 1.2 Mission

To improve access to structured and reusable information about Sri Lanka by connecting datasets, original publications, contributors and research communities.

## 1.3 Core Principles

1. Open contribution: Anyone can submit datasets.
2. Decentralized hosting: External hosting is the default.
3. Transparent provenance: Every dataset should identify its original sources.
4. Quality assurance: Human review and automated validation.
5. Attribution: Contributors and original data sources must receive appropriate credit.
6. Interoperability: Adopt established metadata standards.
7. Accessibility: Make datasets easy to discover and use.
8. Independence: SLOD is not an official Government of Sri Lanka platform.

## 1.4 Product Decisions

| Decision | Finalized approach |
|---|---|
| Dataset publishing | Anyone can submit; SLOD reviews before publication |
| Dataset hosting | External hosting by default; optional SLOD uploads |
| Verification | Manual review + automated quality checks |
| Government datasets | Included with clear source attribution |
| Initial language | English, with Sinhala and Tamil readiness |
| First-release priority | Discovery, contribution, provenance and administration |

---

# 2. Product Scope

The first release must provide a functional public dataset directory and a complete submission and review workflow.

## 2.1 Public Features

- Homepage
- Dataset discovery
- Dataset search and filtering
- Dataset detail pages
- Category directory
- Government source directory
- Contributor profiles
- Dataset submission
- Dataset citations
- Dataset download and external repository links
- Public API
- About and methodology pages

## 2.2 Contributor Features

- Account registration and authentication
- Dataset submission
- External repository registration
- Optional direct dataset upload
- Submission status tracking
- Dataset editing
- Dataset update requests
- Contributor profile management

## 2.3 Administration Features

- Administrative dashboard
- Submission review queue
- Dataset approval and rejection
- Metadata editing
- Source management
- Contributor management
- Automated quality reports
- Dataset verification management
- Audit logs
- Featured dataset management

## 2.4 Explicitly Out of Scope for the First Release

- AI-powered semantic search
- AI-generated dataset metadata
- Advanced interactive visualizations
- Full geospatial exploration
- Dataset discussions and social networking
- Automated government website crawling
- Automated extraction of government publications
- Sinhala and Tamil user interfaces
- Microservices architecture

These can be introduced in later releases.

---

# 3. Website Information Architecture

## 3.1 Primary Navigation

The main navigation should contain:

- Home
- Explore Datasets
- Categories
- Sources
- Contribute
- About

Authentication controls:

- Sign in
- Create account

Authenticated contributors additionally receive access to their dashboard.

## 3.2 URL Structure

| Route | Purpose |
|---|---|
| `/` | Homepage |
| `/datasets` | Dataset directory |
| `/datasets/[slug]` | Dataset detail |
| `/categories` | Category directory |
| `/categories/[slug]` | Category details |
| `/sources` | Source institution directory |
| `/sources/[slug]` | Institution details |
| `/contributors` | Contributor directory |
| `/contributors/[username]` | Contributor profile |
| `/collections` | Dataset collections |
| `/collections/[slug]` | Collection details |
| `/contribute` | Contribution information |
| `/submit` | Dataset submission |
| `/dashboard` | Contributor dashboard |
| `/dashboard/datasets` | Contributor datasets |
| `/dashboard/submissions` | Submission management |
| `/dashboard/profile` | Profile settings |
| `/admin` | Administration |
| `/admin/submissions` | Submission review |
| `/admin/datasets` | Dataset management |
| `/admin/sources` | Source management |
| `/admin/contributors` | Contributor management |
| `/admin/reviews` | Review management |
| `/admin/audit-logs` | Audit history |
| `/about` | About SLOD |
| `/methodology` | Data methodology |
| `/api/v1/*` | Public API |

---

# 4. Homepage Specification

The homepage should communicate SLOD's purpose immediately and make dataset discovery the primary interaction.

## 4.1 Hero Section

Content:

**Headline:** Discover Sri Lanka's Data.

**Description:** Explore structured datasets about Sri Lanka, collected from public sources and independent contributors.

Primary action:
- Explore datasets

Secondary action:
- Contribute a dataset

Include a prominent dataset search field.

## 4.2 Platform Statistics

Display real database-backed statistics:

- Total published datasets
- Total contributors
- Total source institutions
- Total categories

Never use fabricated or hardcoded statistics.

## 4.3 Category Navigation

Initially introduce these categories:

1. Agriculture
2. Economics and Finance
3. Demographics
4. Education
5. Health
6. Environment
7. Transport
8. Infrastructure
9. Tourism
10. Government and Public Administration
11. Industry and Trade
12. Science and Technology

Categories should be manageable through the admin dashboard.

## 4.4 Dataset Sections

- Featured datasets
- Recently published datasets
- Recently updated datasets
- Popular datasets (only when actual usage metrics are available)

## 4.5 Other Homepage Sections

- Featured government sources
- How SLOD works
- How to contribute
- Contributor highlights
- About SLOD
- Footer navigation

---

# 5. Dataset Discovery

This is one of the most important modules.

Route: `/datasets`

## 5.1 Search

Implement PostgreSQL full-text search.

Searchable fields:

- Dataset title
- Description
- Keywords
- Categories
- Tags
- Institution names
- Contributor names

Support partial matching and sensible ranking.

## 5.2 Filtering

Provide the following filters:

- Category
- Subcategory
- Source institution
- Contributor
- File format
- License
- Verification status
- Publication date
- Last updated date
- Geographic coverage
- Temporal coverage
- Hosting provider

## 5.3 Sorting

- Recently published
- Recently updated
- Alphabetical
- Most downloaded (when reliable download data is available)

## 5.4 Dataset Cards

Each result should display:

- Dataset title
- Short description
- Category
- Contributor
- Source institution
- Publication date
- Available formats
- Verification status

Cards should link to the permanent SLOD dataset page.

## 5.5 Pagination

Use server-side pagination.

Support URL query parameters so search and filters can be shared and indexed.

---

# 6. Dataset Detail Pages

Route: `/datasets/[slug]`

Every published dataset must have a permanent canonical URL.

## 6.1 Header

Display:

- Dataset title
- Description
- Category
- Verification status
- Contributor
- Last updated date
- Dataset version

## 6.2 Dataset Actions

- Open external repository
- Download available distributions
- Copy citation
- Copy dataset URL
- Report a problem

## 6.3 Dataset Information Sections

### Overview
Detailed description and intended use cases.

### Metadata
- Dataset identifier
- Creator
- Publisher
- Publication date
- Last updated date
- Temporal coverage
- Geographic coverage
- License
- Language
- Keywords

### Data Preview
Display a small sample of structured data when supported.

Do not automatically download large external files just to render a preview.

### Sources
List original publications, documents and institutions.

For extracted datasets, provide links to original documents and relevant page or table references where available.

### Methodology
Document:

- Extraction method
- Transformation process
- Cleaning procedures
- Assumptions
- Limitations
- Known issues

### Data Dictionary
Display:

- Column name
- Data type
- Description
- Units
- Allowed values where applicable

### Quality Report
Display automated validation results and review findings.

### Versions
Show release history and update notes.

### Citation
Provide BibTeX and plain-text citation formats.

---

# 7. Dataset Contribution System

Anyone should be able to submit datasets.

All submissions require review before becoming publicly published.

## 7.1 Submission Types

Support three submission methods.

### A. External Repository

The contributor provides a URL pointing to a dataset repository.

Initially support:

- Hugging Face
- GitHub
- Zenodo
- Other publicly accessible HTTP(S) repositories

### B. Direct Upload

Allow optional uploads for contributors who do not have an external repository.

Initial supported formats:

- CSV
- XLSX
- JSON
- Parquet
- ZIP containing supported files

Apply configurable file-size limits.

Uploaded files must pass security and integrity checks.

### C. Government Source Submission

Allow users to suggest:

- Government institutions
- Annual reports
- Statistical bulletins
- Government publications
- Existing government datasets

These suggestions enter a separate source-review workflow.

## 7.2 Required Metadata

| Field | Requirement |
|---|---|
| Dataset title | Required |
| Description | Required |
| Contributor | Required |
| Category | Required |
| Repository or file | Required |
| Original source | Required when applicable |
| License | Required |
| Publication date | Optional |
| Temporal coverage | Optional |
| Geographic coverage | Optional |
| Keywords | Optional |
| Methodology | Recommended |
| Data dictionary | Recommended |

## 7.3 Submission Workflow

1. Contributor signs in.
2. Contributor chooses submission type.
3. Contributor provides repository URL or uploads files.
4. System retrieves available metadata.
5. Contributor completes missing metadata.
6. System performs preliminary validation.
7. Contributor submits the dataset.
8. Submission enters the review queue.
9. Reviewer inspects provenance, licensing and quality.
10. Reviewer approves, rejects or requests changes.
11. Approved dataset becomes publicly visible.

## 7.4 Submission Statuses

- Draft
- Submitted
- Under Review
- Needs Changes
- Approved
- Rejected
- Archived

Keep publication status separate from verification status.

For example, an approved dataset can initially carry the `Metadata Reviewed` verification level.

---

# 8. Verification and Quality Assurance

SLOD must combine automated quality checks with human review.

## 8.1 Verification Levels

### Community Submitted
Metadata and source information supplied by the contributor.

### Metadata Reviewed
SLOD has reviewed the dataset's documentation, provenance and licensing information.

### Data Validated
SLOD has additionally inspected the dataset structure and performed documented quality checks.

Do not imply government endorsement through any verification level.

## 8.2 Automated Checks

Run automated validation where supported:

- File integrity
- File readability
- Schema consistency
- Column types
- Missing values
- Duplicate records
- Date validity
- Numeric anomalies
- Encoding problems
- Repository availability
- Source URL availability
- Metadata completeness
- License information

## 8.3 Validation Reports

Each validation run should record:

- Validation timestamp
- Dataset version
- Checks performed
- Passed checks
- Failed checks
- Warnings
- Error details
- Validator version

Validation should be repeatable.

A failed optional quality check should not automatically prevent publication.

## 8.4 Human Review Checklist

Reviewers should verify:

1. Dataset relevance to Sri Lanka.
2. Dataset title and description.
3. Contributor attribution.
4. Original source identification.
5. Redistribution and licensing conditions.
6. Methodology documentation.
7. Dataset structure.
8. Potential misleading claims.
9. Duplicate catalogue entries.
10. Sensitive or personal information concerns.

Reviewers must record their decisions and explanations.

---

# 9. Government Source Registry

Route: `/sources`

The source directory is a core SLOD feature.

It should catalogue government institutions and other original data publishers.

## 9.1 Source Records

Each source institution should have:

- Name
- Description
- Official website
- Institution type
- Contact information where publicly available
- Subject categories
- Publications
- Related datasets
- Last reviewed date

## 9.2 Publication Registry

A publication represents an original report, bulletin or other document.

Fields:

- Publication title
- Source institution
- Publication URL
- Publication year
- Publication date
- Publication type
- Subject categories
- Temporal coverage
- Language
- Related datasets
- Document format

## 9.3 Dataset-to-Source Relationships

Support many-to-many relationships.

A dataset may be derived from multiple publications.

A publication may contribute to multiple datasets.

## 9.4 Source Discovery Status

For internal administration, support:

- Discovered
- Pending Review
- Approved
- Extraction Planned
- Processing
- Processed
- Archived

These statuses are internal source-management statuses and should not be confused with dataset verification.

---

# 10. Contributor Profiles

Route: `/contributors/[username]`

Each contributor should have a public profile.

Fields:

- Username
- Display name
- Profile image
- Biography
- Organization (optional)
- Website
- GitHub
- Hugging Face
- Published datasets
- Contribution history

Allow contributors to edit their own profiles.

Organization affiliation must not be presented as verified unless it has been checked.

---

# 11. Admin Dashboard

Route: `/admin`

The admin interface is responsible for platform operations and content quality.

## 11.1 Dashboard Overview

Display:

- Published datasets
- Pending submissions
- Datasets under review
- Registered contributors
- Source institutions
- Recent administrative activity

## 11.2 Modules

### Dataset Management
- Search datasets
- Edit metadata
- Feature datasets
- Archive datasets
- Inspect distributions
- Manage source relationships

### Submission Review
- View pending submissions
- Inspect metadata
- Inspect external repository
- View automated validation results
- Approve submissions
- Reject submissions
- Request changes
- Add internal review notes

### Source Management
- Create and edit institutions
- Manage publications
- Link datasets
- Track source discovery status

### Contributor Management
- View contributors
- Manage roles
- Suspend accounts when necessary
- Review contribution history

### Quality Management
- Inspect validation reports
- Run validation again
- Record manual findings
- Manage verification levels

### Audit Logs
Record administrative actions, including:

- Dataset approval
- Dataset rejection
- Metadata changes
- Verification changes
- User role changes
- Dataset archival

---

# 12. User Roles and Permissions

| Role | Permissions |
|---|---|
| Visitor | Browse and access public datasets |
| Contributor | Submit and manage own submissions |
| Reviewer | Review submissions and validation reports |
| Editor | Publish and manage catalogue entries |
| Administrator | Manage users, content and configuration |
| Super Administrator | Full platform control |

Enforce all permissions on the server.

Never rely exclusively on frontend visibility controls.

---

# 13. Dataset Hosting and Distribution

External hosting is the default.

SLOD should not require contributors to transfer dataset ownership or repository control.

## 13.1 External Providers

Initially support:

- Hugging Face
- GitHub
- Zenodo
- Direct HTTP(S) download URLs

Provider integrations should be modular.

## 13.2 SLOD Hosting

Allow optional direct uploads.

Store uploaded files using S3-compatible object storage.

Keep file metadata and storage references in PostgreSQL.

## 13.3 Distribution Model

A dataset can have multiple distributions.

Example:

Dataset: Sri Lanka Vegetable Prices

- CSV distribution
- Parquet distribution
- Original PDF publications
- GitHub extraction scripts

Represent each distribution independently.

## 13.4 Availability Monitoring

Periodically check external repository availability.

Store:

- Last checked date
- Availability status
- Last successful check
- Last known repository metadata

A temporary external provider failure must not remove the SLOD catalogue entry.

---

# 14. Public API

Base URL:

`https://slod.org/api/v1`

Provide a documented public REST API.

## 14.1 Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /datasets` | List published datasets |
| `GET /datasets/{slug}` | Dataset details |
| `GET /datasets/{slug}/versions` | Dataset versions |
| `GET /categories` | Categories |
| `GET /sources` | Source institutions |
| `GET /sources/{slug}` | Source details |
| `GET /contributors` | Contributors |
| `GET /collections` | Collections |
| `GET /search` | Search |
| `GET /statistics` | Catalogue statistics |

## 14.2 API Requirements

- JSON responses
- Pagination
- Filtering
- Sorting
- Search
- Rate limiting
- Consistent error responses
- API documentation
- Versioned endpoints

Only publicly published catalogue data should be accessible through unauthenticated endpoints.

Never expose private submissions, internal notes or personal account information.

## 14.3 Metadata Standards

Use W3C DCAT 3 as the foundation for the catalogue metadata model.

Map internal entities to appropriate DCAT concepts:

- Dataset
- Distribution
- Data service
- Catalog
- Publisher
- License
- Temporal coverage
- Spatial coverage

Provide machine-readable catalogue exports.

Support JSON-LD and DCAT-compatible serialization.

Do not force every internal application field into DCAT if it does not have an appropriate equivalent.

---

# 15. Database Design

Use PostgreSQL.

Recommended core entities:

## Identity and Access
- users
- contributor_profiles
- organizations
- user_roles

## Dataset Catalogue
- datasets
- dataset_distributions
- dataset_versions
- categories
- tags
- dataset_tags
- collections
- collection_datasets

## Provenance
- sources
- publications
- dataset_sources

## Contribution
- submissions
- submission_files
- submission_reviews

## Quality
- validation_runs
- validation_results
- verification_records

## Platform Operations
- issues
- audit_logs
- repository_checks
- featured_datasets

## Important Relationships

- One contributor can publish many datasets.
- One dataset can have multiple distributions.
- One dataset can have multiple versions.
- One dataset can reference multiple source publications.
- One source institution can publish multiple publications.
- One publication can contribute to multiple datasets.
- One dataset can belong to multiple collections.
- One submission can have multiple review records.
- One dataset can have multiple validation runs.

Use UUIDs for internal identifiers.

Use stable, human-readable slugs for public dataset URLs.

Keep external repository identifiers separate from internal SLOD identifiers.

---

# 16. Technical Architecture

## 16.1 Recommended Stack

| Layer | Technology |
|---|---|
| Framework | Next.js App Router |
| Language | TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| Database | PostgreSQL |
| Database hosting | Neon |
| ORM | Prisma |
| Authentication | Clerk or Auth.js |
| File storage | S3-compatible storage |
| Search | PostgreSQL full-text search |
| Background processing | Background job queue |
| Deployment | Vercel |
| Validation | Python-based processing workers where needed |
| API | Next.js REST endpoints |

## 16.2 Architecture Style

Use a modular monolith.

Recommended modules:

- Identity
- Catalogue
- Discovery
- Contributions
- Sources
- Provenance
- Quality Assurance
- Administration
- API
- Integrations

Keep business logic independent of UI components.

Use background jobs for:

- External repository inspection
- Metadata synchronization
- File validation
- File processing
- Repository availability checks

Do not perform long-running operations inside normal HTTP requests.

## 16.3 External Integrations

Implement provider adapters.

Each adapter should handle:

- URL recognition
- Repository identification
- Metadata retrieval
- File listing
- Availability checks
- Provider-specific error handling

The catalogue must continue functioning when an integration is unavailable.

---

# 17. Security Requirements

## Authentication
- Secure account registration
- Email verification
- Password or identity-provider security
- Role-based authorization

## Submission Security
- URL validation
- Server-side request forgery prevention
- Private IP and localhost blocking
- Upload size limits
- MIME-type and file-signature checks
- File scanning
- ZIP decompression limits
- Safe file handling

## Platform Security
- Rate limiting
- CSRF protection where applicable
- Secure session management
- Input validation
- Output sanitization
- Database access controls
- Audit logging
- Secure environment variables

Never execute uploaded code or extraction scripts on the application server.

---

# 18. Licensing, Attribution and Governance

SLOD must distinguish between publicly accessible information and information that is legally reusable.

For every dataset, capture licensing information where available.

Required policies:

- Terms of Service
- Privacy Policy
- Dataset Submission Guidelines
- Licensing and Attribution Policy
- Copyright and Takedown Policy
- Dataset Review Policy
- Corrections and Retractions Policy
- Contributor Guidelines

Do not automatically assign an open license to extracted data.

Record original source attribution and redistribution restrictions.

SLOD must clearly identify itself as an independent initiative and must not imply official government affiliation.

---

# 19. Internationalization and Accessibility

English is the first-release language.

However, the application must be designed for future Sinhala and Tamil support.

Requirements:

- Unicode-compatible database fields
- Locale-aware formatting
- Translation-ready UI components
- Language-aware metadata
- No hardcoded interface strings
- Support for future localized URLs where appropriate

Target WCAG 2.2 AA accessibility practices.

Support:

- Keyboard navigation
- Screen readers
- Proper color contrast
- Accessible tables
- Accessible forms
- Responsive layouts

---

# 20. Search Engine Optimization

Every published dataset must have a crawlable public detail page.

Implement:

- Unique page titles
- Meta descriptions
- Canonical URLs
- Open Graph metadata
- XML sitemap
- robots.txt
- Dataset structured data
- JSON-LD where appropriate
- Semantic HTML
- Clean URL structures

Dataset pages should remain indexable even if their external repository is temporarily unavailable.

Do not expose private or pending submissions to search engines.

---

# 21. UI and Design System

## Visual Direction

SLOD should look like a modern research and data platform.

Avoid traditional government-portal styling.

### Suggested Design Tokens

| Element | Value |
|---|---|
| Primary | `#166534` |
| Secondary | `#22C55E` |
| Background | `#FAFCFA` |
| Surface | `#FFFFFF` |
| Primary text | `#17231C` |
| Secondary text | `#647067` |
| Typography | Inter |
| UI approach | Minimal, editorial, research-oriented |

Support both light and dark themes if feasible.

Prioritize:

- Readability
- Consistent spacing
- Accessible interactions
- Clear information hierarchy
- Responsive layouts
- Data table usability

---

# 22. Development Phases

## Phase 1 — Core Platform

Primary objective: Launch a functioning public directory.

Implement:

- Homepage
- Dataset directory
- Search and filtering
- Dataset detail pages
- Contributor profiles
- External repository registration
- Basic direct upload
- Source directory
- Dataset submission workflow
- Authentication
- Admin dashboard
- Manual review
- Basic automated validation
- Public API

## Phase 2 — Catalogue Maturity

Implement:

- Advanced validation reports
- Dataset versions
- Collections
- Organization profiles
- Enhanced source registry
- External repository synchronization
- Dataset issue reporting
- Enhanced API documentation
- DCAT-compatible exports

## Phase 3 — Ecosystem Expansion

Implement:

- Advanced discovery
- Automated source monitoring
- Dataset request board
- AI-assisted metadata
- AI-powered search
- Interactive data visualization
- Sinhala and Tamil interfaces
- Researcher workspaces

Do not delay the first release to implement Phase 2 or Phase 3 features.

---

# 23. MVP Acceptance Criteria

The first release is considered complete when the following conditions are met.

## Public Discovery
- Visitors can browse published datasets without an account.
- Visitors can search and filter datasets.
- Each dataset has a permanent detail page.
- Dataset details display contributors, sources, licenses and distributions.
- External repository links work.
- Public API returns published catalogue entries.

## Contribution
- Anyone can register and submit a dataset.
- External repository submissions work.
- Optional file uploads work.
- Required metadata is validated.
- Submissions remain private until approved.
- Contributors can track their submission status.

## Review and Quality
- Administrators can inspect pending submissions.
- Reviewers can approve, reject or request changes.
- Automated validation runs where applicable.
- Validation reports are retained.
- Verification levels are assigned through documented review.
- Administrative decisions are recorded.

## Provenance
- Datasets can reference multiple source publications.
- Publications are linked to source institutions.
- Original publication URLs are accessible.
- Dataset methodologies can be documented.
- Contributors receive appropriate attribution.

## Security
- Server-side permissions are enforced.
- Uploaded files are validated.
- External URLs are protected against SSRF.
- Private submissions cannot be accessed publicly.
- Administrative activity is audited.

## Usability
- Responsive desktop and mobile interfaces.
- Accessible navigation and forms.
- Search-engine-indexable public pages.
- Clear distinction between SLOD and official government services.

---

# 24. Project Success Metrics

Track actual usage rather than vanity metrics.

### Catalogue Growth
- Published datasets
- New datasets per month
- Source institutions represented
- Dataset category coverage
- Historical coverage

### Community Growth
- Registered contributors
- Active contributors
- Submission approval rate
- Average review time
- Repeat contributors

### Dataset Quality
- Percentage with documented provenance
- Percentage with clear licensing
- Percentage with data dictionaries
- Percentage with validation reports
- Number of reported and resolved dataset issues

### Discovery
- Dataset page views
- Search queries
- Search-to-dataset-view conversion
- External repository clicks
- API usage

Do not optimize for dataset quantity at the expense of quality.

---

# 25. Final Product Definition

SLOD is an independent, community-driven directory for discovering structured datasets about Sri Lanka.

It combines:

1. A searchable public dataset catalogue.
2. A decentralized contribution and publishing system.
3. A government source and publication registry.
4. Transparent provenance and attribution.
5. Human-reviewed and automatically validated datasets.
6. An API-first, interoperable metadata architecture.

The first release should prioritize four things:

**Discovery. Contribution. Provenance. Administration.**

Everything else should build upon these foundations.

The primary objective is not to become another government data portal or another file-hosting service.

It is to become the place where people can discover, understand and access Sri Lankan datasets regardless of where those datasets are hosted.

**SLOD — Discover Sri Lanka's Data.**