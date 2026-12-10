# Public API

SLOD's catalogue records are available as JSON through a free, read-only API. No account or key is needed.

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

Each client may make a limited number of requests per minute. Every response carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers. When the limit is reached the API answers `429 Too Many Requests` with a `Retry-After` header: wait that many seconds before trying again. If you need the whole catalogue, page through it slowly rather than in parallel.

## Errors

Errors have one shape:

```
{ "error": { "code": "invalid_parameter", "message": "…", "details": [ { "parameter": "sort", "message": "…" } ] } }
```

Unknown, repeated or invalid query parameters are rejected with `400` rather than ignored, so a typo never silently returns unfiltered results. Records that do not exist or are not published return `404`. The API is read-only: other methods return `405`.

## Terms

Use of the API is covered by the [Terms of Service](/policies/terms). Catalogue metadata is provided as described in the [Licensing and Attribution policy](/policies/licensing); each dataset's own licence governs the data it describes.
