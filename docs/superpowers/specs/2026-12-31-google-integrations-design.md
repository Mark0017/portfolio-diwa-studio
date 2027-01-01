# Google integrations: Gmail, Calendar and Sheets

Approved in conversation on 2026-12-31.

## Why

The owner signs in with Google once, without pasting keys, and can then build a booking agent for
visitors to the demo site, and an email reader and an expense tracker that only the owner can use.

## Decisions made by the owner

- Visitors can book from the public widget, orb and portfolio site.
- After a booking the agent confirms in the chat only. Google sends no email, and the visitor is not
  added as a guest. Their name and reason are in the owner's event. The agent does not ask for
  an email address (changed by the owner the same evening); one the visitor offers is noted.
- Every booking gets a Google Meet link, which the agent gives to the visitor (added the same evening).
- Gmail and expense tools exist only in the admin "Try it" chat and voice. The backend enforces it.
- Gmail is read-only. Totals are calculated in code.
- Work stays uncommitted. One new table is added to the live Supabase database.

## Approaches considered

1. **Our own OAuth flow and small REST calls through `OutboundHttp`** (chosen). Keeps the address
   protection, time and size limits, and the existing provider pattern. No new dependency.
2. Google's `googleapis` SDK. Less request code, but it bypasses `OutboundHttp` and is a large dependency.
3. Supabase's Google sign-in. It would tie the admin login to Google and does not refresh Google tokens for us.

## Design

**Account.** One `google_accounts` row: email, granted scopes, encrypted refresh token, `needs_reconnect`.
Access tokens stay in memory. The `state` value is a signed JWT (10 minutes) whose id can be used once.

**Permissions**, asked for per app, added to those already granted:

| App | Google permission |
| --- | --- |
| Calendar | `calendar.freebusy`, `calendar.calendarlist.readonly`, `calendar.events.owned` |
| Gmail | `gmail.readonly` |
| Sheets, new sheet | `drive.file` (only files this app creates) |
| Sheets, own sheet | `spreadsheets` (Google has nothing narrower without the Drive API) |

**Several actions per integration.** A provider has a list of actions. One with a single unnamed action
keeps its tool name (`slack`), others are `gmail_search`, `googlecalendar_book` and so on.

**Who is talking.** `toolsFor(agent, { owner })` leaves out owner-only providers unless `owner` is true.
It defaults to false, so a caller that forgets it exposes nothing.

**Calendar.** Reads busy times only, never event details. Booking holds a lock per calendar, checks the
owner's rules and busy times again, then inserts. A taken time returns the nearest free ones.

**Sheets.** Cells are written as typed values, so a note such as `=1+1` is never run as a formula.
Money is added up in whole cents.

**Date and time.** The prompt states the current date, time and zone: the calendar's zone, or Asia/Manila.

**False "That's done."** Lookups no longer count as something done.

## Limits

- Google shows the wrong-account error on its own page and does not return, so the UI says beforehand which account to use.
- A changed Google password ends connections that include Gmail; the UI then shows "Reconnect Google".
- The single-use record and the booking lock live in memory, like the existing hourly limit: one API process.
- The New agent wizard keeps its draft in memory, so Google is connected from an existing agent's tab.
