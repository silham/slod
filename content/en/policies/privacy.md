# Privacy Policy

This policy explains what personal information SLOD collects and how it is used.

## Browsing

You can browse the catalogue without an account. SLOD does not use advertising or cross-site tracking cookies. To understand which datasets are useful, SLOD keeps daily aggregate counts of dataset page views, link clicks and downloads. These counts are not linked to individual visitors and no IP addresses are stored with them.

## Public API

To enforce rate limits on the [Public API](/developers), SLOD derives a key from each client's IP address with a one-way keyed hash. The key is used only to count requests in one-minute windows and is not kept as a lasting record, and SLOD does not store the address itself for this purpose. Where a shared rate-limit store is used, only the hashed key is sent to it, and it expires automatically. API use is otherwise counted only as a daily total of requests, which is not linked to individual clients.

## Accounts

If you create an account, SLOD stores your name, email address and, if you sign in with GitHub or Google, the identifier that service provides. Session records include your IP address and browser information for security purposes and expire with the session.

## Security checks

Where it is switched on, the sign-up form and the last step of a submission use Cloudflare Turnstile to tell people from automated programs. When one of these loads, your browser connects to Cloudflare, which receives your IP address and information about your browser and device, and returns a token. SLOD sends that token to Cloudflare to check it.

## Public profile

Contributors have a public profile showing their display name, username, any bio, website and affiliation they choose to add, and the datasets they have published. Your email address is never shown publicly. Affiliations are shown as self-reported unless SLOD has verified them.

## Email

SLOD sends email only for account security (verification and sign-in links) and for updates about your own submissions.

## Your choices

You can update your profile at any time. To ask for your account to be deleted, use the contact channel listed on this page. Published dataset records may remain in the catalogue with attribution to you, in line with the [Corrections and Retractions Policy](/policies/corrections).

## Contact

A dedicated privacy contact address will be published here before contributor accounts launch.
