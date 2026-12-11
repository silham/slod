# Provider API fixtures

Captured on 2026-12-09 from the live public APIs through a web-fetch tool, which passed each body through a model and returned it **truncated**: long strings are cut to about 125 characters plus "…", and long arrays are cut to their first 3 items. The bodies show the real shape and field names but are not byte-exact copies of the server responses. Re-capture them with `curl -sS <url> -o <file>` when convenient.

| File | Source |
| --- | --- |
| `hf-dataset-imdb.json` | `https://huggingface.co/api/datasets/stanfordnlp/imdb` |
| `hf-tree-imdb.json` | `https://huggingface.co/api/datasets/stanfordnlp/imdb/tree/main` |
| `github-repo-covid-19.json` | `https://api.github.com/repos/datasets/covid-19` (`license: null`; the `/license` endpoint returned 404) |
| `github-repo-with-license.json` | **Derived**, not captured: the covid-19 body with `license` set to GitHub's documented licence object shape |
| `zenodo-record-10337741.json` | `https://zenodo.org/api/records/10337741` |
