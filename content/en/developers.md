# Public API

SLOD's catalogue records are available as JSON through a free API. Reading the catalogue needs no account or key. Contributors can also [submit datasets through the API](#submitting-datasets) with a personal access token.

## What it covers

The API returns the same published records as the website: datasets with their provenance, licence, distributions and latest quality results, plus categories, source institutions, contributors and catalogue statistics. Submissions under review, archived datasets and private account details are never returned.

SLOD is a catalogue. The data files themselves are hosted elsewhere, so follow each distribution's links to download them, and check the licence recorded for each dataset before reuse. SLOD is an independent initiative and is not affiliated with the Government of Sri Lanka.

## Quick start

List the most recently published datasets:

```
curl {{origin}}/api/v1/datasets
```

Search, filter and page through results with the same options as the Explore Datasets page:

```
curl "{{origin}}/api/v1/datasets?q=rainfall&format=CSV&sort=updated&page=2&pageSize=50"
```

List responses have `data`, `meta` (page, pageSize, total, pageCount) and `links` (self, next, prev). Follow `links.next` until it is null to read every page.

## Rate limits

Each client may make a limited number of requests per minute. Every response carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers. Calls that change something (submitting) have their own per-token limit, described under [Submitting datasets](#submitting-datasets). When the limit is reached the API answers `429 Too Many Requests` with a `Retry-After` header: wait that many seconds before trying again. If you need the whole catalogue, page through it slowly rather than in parallel.

## Errors

Errors have one shape:

```
{ "error": { "code": "invalid_parameter", "message": "…", "details": [ { "parameter": "sort", "message": "…" } ] } }
```

Unknown, repeated or invalid query parameters are rejected with `400` rather than ignored, so a typo never silently returns unfiltered results. Records that do not exist or are not published return `404`. The catalogue endpoints are read-only: methods other than `GET` return `405`. Submission errors use the same shape and are listed under [Submitting datasets](#submitting-datasets).

## Submitting datasets

Contributors can send datasets to SLOD from a script instead of the website. The API does what the submit pages do, step by step: it creates a draft, takes the metadata, a repository link or data files, and sends the draft for review. **Every submission is still reviewed by a person before anything is published**, whichever way it arrives, and the same checks, ownership rules and daily limits apply.

There are four things you can submit:

- a new dataset described by a link to a repository (Zenodo, Kaggle, GitHub and similar),
- a new dataset made of files you upload,
- a suggestion for a government institution or publication SLOD should list, and
- a change to a dataset you contributed that is already published.

### Get a token

Sign in with a verified email address, open [API tokens](/dashboard/tokens) in your dashboard, give the token a name and choose when it expires. The token is shown **once**. Send it on every request:

```
Authorization: Bearer slod_pat_…
```

A token acts as you, so treat it like a password: keep it in a secret store or environment variable, never in a repository or a web page. Use it from scripts and servers only. Responses carry no CORS headers, so browsers cannot call these endpoints, on purpose. You can have five active tokens. Revoke one in the dashboard at any time; tokens also stop working when they expire, and when an account is suspended.

A missing, malformed, expired or revoked token gets `401` with a `WWW-Authenticate` header. A suspended account, or an unverified email on a request that changes something, gets `403`. Reading the catalogue endpoints never needs a token.

```
export SLOD_TOKEN=slod_pat_…
curl -H "Authorization: Bearer $SLOD_TOKEN" {{origin}}/api/v1/submissions
```

### Limits

- Each token may make a limited number of changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) per minute, and the response headers show where you stand. Reads (`GET`) do not use that allowance. Poll a submission no more often than every five seconds.
- Per account, per day: 20 submissions created, 10 sent for review. Repository checks: 30 an hour. Uploads: 50 files a day, 10 files per submission, each up to 100 MiB by default, with the extensions `csv`, `tsv`, `json`, `geojson`, `xlsx`, `parquet` and `zip`. Reaching one gives `429`.

### Describing a dataset

A draft's `metadata` has the same fields as the website form. Names and limits are in the `DatasetMetadata` schema of the [OpenAPI document](/api/v1/openapi.json). In short:

- Text: `title` (3–200 characters), `summary` (10–300), `description` (30–20,000), and optional notes such as `useCases`, `limitations` and `knownIssues`.
- `language` is `en`, `si`, `ta` or `mul`. `keywords` is a list of up to 20.
- Dates are `YYYY-MM-DD`: `issuedDate`, `temporalStart`, `temporalEnd`.
- `licenseId` is one of the licences the form offers (`CC-BY-4.0`, `CC0-1.0`, `ODbL-1.0` and so on), `custom` with a `licenseName`, or `unknown` with `redistributionNotes`.
- `category` and `subcategory` are **slugs**, taken from `GET /categories`. Each entry of `sources` names a SLOD source by its `source` slug (from `GET /sources`), or gives `name`, `url` and `publicationUrl` for one SLOD does not list yet. If the data has no separate original source, set `originalSourceNotApplicable` to `true` instead.
- `links` lists other places the dataset is published, each with a `url` and optional `label`.

Everything is slug-based: the API never asks for, or shows, internal ids.

### Editing a draft

`PATCH /submissions/{id}` takes `{ "metadata": { … } }` and changes only the fields you send. A key replaces its previous value (lists are replaced whole), and `null` removes it. Changing `category` also clears the old `subcategory` unless you send a new one. Unknown fields are an error, so a typo is reported and not silently ignored. Concurrent edits are last-write-wins.

Only a draft, or a submission that reviewers sent back for changes, can be edited. After you send it for review it is locked: `PATCH` and `DELETE` give `409`. A draft that was never submitted can be deleted with `DELETE /submissions/{id}`.

### New dataset from a repository link

```
# 1. Create a draft. The metadata is optional here and can be added later.
curl -X POST {{origin}}/api/v1/submissions \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d '{
    "type": "EXTERNAL_REPOSITORY",
    "metadata": {
      "title": "Monthly rainfall by district",
      "summary": "Monthly rainfall totals for every district of Sri Lanka.",
      "description": "Monthly rainfall totals, compiled from published bulletins, for every district from 2010 onward.",
      "category": "environment",
      "licenseId": "CC-BY-4.0",
      "keywords": ["rainfall", "climate"],
      "sources": [{ "source": "department-of-meteorology", "pageReference": "Table 3" }]
    }
  }'
# → 201, with the new submission and its `id`; the Location header points at it.

# 2. Give it the repository. SLOD's worker reads the repository's metadata in the background.
curl -X PUT {{origin}}/api/v1/submissions/$ID/repository \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d '{ "url": "https://zenodo.org/records/1234567" }'
# → 202. Poll GET /submissions/$ID until repository.inspection.status is SUCCEEDED or FAILED.

# 3. Fix or complete anything the check did not fill in.
curl -X PATCH {{origin}}/api/v1/submissions/$ID \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d '{ "metadata": { "geographicCoverage": "Sri Lanka, all districts" } }'

# 4. Send it for review.
curl -X POST {{origin}}/api/v1/submissions/$ID/submit -H "Authorization: Bearer $SLOD_TOKEN"
# → 200 with "status": "SUBMITTED"
```

The repository address must be a public `http` or `https` link. Addresses on private networks are refused. A failed check is reported in `repository.inspection` and does not stop you from submitting.

### New dataset from files

Create the draft with `"type": "DIRECT_UPLOAD"`, then add each file in three steps. SLOD never receives the bytes through the API: you send them straight to storage with a short-lived address.

```
# 1. Ask for an upload address. Declare the exact size in bytes.
curl -X POST {{origin}}/api/v1/submissions/$ID/files \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d "{ \"name\": \"rainfall.csv\", \"size\": $(wc -c < rainfall.csv) }"
# → 201 with file.id, upload.url, upload.headers and upload.expiresAt.

# 2. PUT the file to that address. Send the headers listed in upload.headers, and exactly the declared size.
curl -X PUT --upload-file rainfall.csv -H "Content-Type: application/octet-stream" "$UPLOAD_URL"

# 3. Tell SLOD it arrived.
curl -X POST {{origin}}/api/v1/submissions/$ID/files/$FILE_ID/complete -H "Authorization: Bearer $SLOD_TOKEN"
# → 202. The file is checked for size, type and viruses.
```

Poll `GET /submissions/$ID` and watch `files[].status`: it goes from `PENDING_UPLOAD` to `QUARANTINED`, `VALIDATING`, and then `ACCEPTED` or `REJECTED`. A rejected file shows a `rejectionReason`. Remove a file with `DELETE /submissions/$ID/files/$FILE_ID`. You can send the draft for review once no file is still being checked and at least one is `ACCEPTED`. Uploading to a repository submission is a `409`.

### Suggesting a government source

```
curl -X POST {{origin}}/api/v1/submissions \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d '{
    "type": "GOVERNMENT_SOURCE",
    "metadata": {
      "kind": "PUBLICATION",
      "existingSource": "department-of-census-and-statistics",
      "publicationTitle": "Statistical Abstract 2024",
      "publicationUrl": "https://www.statistics.gov.lk/Abstract2024",
      "publicationType": "ANNUAL_REPORT",
      "publicationYear": 2024
    }
  }'
```

`kind` is `INSTITUTION`, `PUBLICATION` or `DATASET`. Give `existingSource` (a slug) for an institution SLOD already lists, or `institutionName`, `institutionWebsite` and `institutionType` to propose a new one. Then send it with `POST /submissions/{id}/submit`.

### Updating a dataset you contributed

```
curl -X POST {{origin}}/api/v1/submissions \
  -H "Authorization: Bearer $SLOD_TOKEN" -H "Content-Type: application/json" \
  -d '{ "dataset": "daily-rainfall-colombo" }'
```

This opens an update draft pre-filled with the published record: change what needs changing with `PATCH`, then submit. `dataset` is the slug of one of your own published datasets. If you already have an open update for it, the call returns that one with `200` instead of creating a second. The published record keeps its current content until a reviewer approves the update.

### Validation errors

A request that is well-formed but not acceptable gets `422` with one entry in `details` per problem. `field` is the path inside `metadata` (or the body), and `code` is stable enough to test for:

```
{
  "error": {
    "code": "validation_failed",
    "message": "Some fields are not valid.",
    "details": [
      { "field": "title", "code": "tooShort", "message": "Too short." },
      { "field": "sources.0.source", "code": "invalid", "message": "Not valid." }
    ]
  }
}
```

Other statuses: `400` for a body that is not valid JSON, `404` for a submission that does not exist or is not yours (the two look the same on purpose), `409` when the submission's state does not allow the action, `413` for a body over the size limit, `415` for a content type other than `application/json`, `429` for a limit, and `503` when file storage is unavailable.

### Following a submission

`GET /submissions` lists your submissions, newest first, in pages. `GET /submissions/{id}` shows one, with its `status`: `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `NEEDS_CHANGES`, `APPROVED` or `REJECTED`. When reviewers ask for changes, `decisionNote` explains what is needed and the submission becomes editable again; change it and submit again. Submissions you made through the API appear in your dashboard like any other.

Not available through the API yet: the dataset's featured image, and anything that needs an administrator or reviewer.

## Terms

Use of the API is covered by the [Terms of Service](/policies/terms). Catalogue metadata is provided as described in the [Licensing and Attribution policy](/policies/licensing); each dataset's own licence governs the data it describes.
