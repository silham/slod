# Privacy Policy

This policy explains what personal information SLOD, the Sri Lanka Open Data Directory, collects and how it is used.

_Last updated: 12 December 2026_

## Browsing

You can browse the catalogue without an account. SLOD does not use advertising or cross-site tracking cookies. To understand which datasets are useful, SLOD keeps daily aggregate counts of dataset page views, link clicks and downloads. These counts are not linked to individual visitors and no IP addresses are stored with them.

## Public API

To enforce rate limits on the [Public API](/developers), SLOD derives a key from each client's IP address with a one-way keyed hash. The key is used only to count requests in one-minute windows and is not kept as a lasting record, and SLOD does not store the address itself for this purpose. Where a shared rate-limit store is used, only the hashed key is sent to it, and it expires automatically. API use is otherwise counted only as a daily total of requests, which is not linked to individual clients.

## Accounts

If you create an account, SLOD stores your name and email address. If you sign up with a password, SLOD stores only a one-way hash of it. Session records include your IP address and browser information for security purposes and expire with the session.

## Signing in with Google or GitHub

You can sign in with a Google or GitHub account instead of a password. SLOD asks only for basic profile access, and receives your name, email address, profile picture, whether the email address is verified, and an account identifier. SLOD uses this information only to create your account, sign you in and fill in your profile name. Your profile picture from Google or GitHub is stored with your account but is not shown publicly.

SLOD does not ask for access to your Gmail, Google Drive, contacts, calendar, repositories or any other data in those accounts. The sign-in tokens the service returns are stored with your account and are not used for anything beyond signing in. SLOD does not sell this information, share it with third parties, use it for advertising, or use it to train AI models. SLOD's use of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements.

You can remove SLOD's access at any time from your [Google account permissions](https://myaccount.google.com/connections) or your GitHub settings. This stops future sign-ins with that account but does not delete your SLOD account. See "Your choices" below.

## Security checks

Where it is switched on, the sign-up form and the last step of a submission use Cloudflare Turnstile to tell people from automated programs. When one of these loads, your browser connects to Cloudflare, which receives your IP address and information about your browser and device, and returns a token. SLOD sends that token to Cloudflare to check it.

## Public profile

Contributors have a public profile showing their display name, username, any bio, website and affiliation they choose to add, and the datasets they have published. Your email address is never shown publicly. Affiliations are shown as self-reported unless SLOD has verified them.

## Where data is kept

SLOD's database runs on a server that SLOD operates. Uploaded files and images are stored with Cloudflare R2. Emails are sent through Resend, and security checks use Cloudflare Turnstile, as described above. SLOD does not sell personal information or share it with anyone else, except where required by law.

## Email

SLOD sends email only for account security (verification and sign-in links) and for updates about your own submissions.

## Your choices

You can update your profile at any time. To ask for a copy of your data, or for your account and the personal information held about you to be deleted, email [hello@slod.org](mailto:hello@slod.org) from the address on your account. Deletion requests are completed within 30 days. Published dataset records may remain in the catalogue with attribution to you, in line with the [Corrections and Retractions Policy](/policies/corrections).

## Contact

For questions about this policy or your personal information, email [hello@slod.org](mailto:hello@slod.org).

## Changes

This policy may be updated. Material changes will be announced on this page with a revised date.
