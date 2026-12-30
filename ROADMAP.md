# Chalkstream Watch roadmap

**Current prototype.** A static HTML, CSS and vanilla JavaScript page reads a JSON snapshot from the Python collector. A scheduled workflow collects hourly and publishes the conditions page to GitHub Pages; observations are not stored in Supabase. The experimental diary has been tested with a private Supabase project. The published site keeps the diary switched off.

Progress: a local, mobile-friendly prototype and central Python snapshot collector display 26 selected measures across seven rivers (the original five plus the Test and Itchen), including EA Hydrology 15-minute and daily-mean flows for the Avon, Nadder and Bourne, with 24-hour, 7-day and 28-day charts. EA documents timestamps in GMT year-round and daily water days starting at 09:00 GMT. See `DATA_AUDIT.md` for verified coverage and `README.md` to run it. The prototype is not yet an installable/offline PWA or a multi-user application; those remain future milestones.

Diary foundation started: a local account/diary/favourites interface, owner-scoped SQL migration, IndexedDB outbox and service-worker shell have been added. The migration was applied to a free Supabase test project with public sign-ups disabled. SQL tests checked selected cross-user access cases and a test user signed in; favourites were added and removed. A Safari test simulated an outage at the application logic layer: entries persisted in IndexedDB across reload, then synchronised to Supabase once, verified by database counts; disposable records were deleted. A form-submission bug and concurrent display duplication were corrected. Five outbox unit tests pass. Actual network-loss, expired-session, cross-device, invitation-email and full two-account API tests remain outstanding; do not use real records yet.

## Product boundary

Chalkstream Watch will be a mobile-first Progressive Web App for personal fishing records and shared environmental context for the Hampshire Avon, Nadder, Wylye, Bourne and Ebble. It will not present reported overflow activity as measured pollution, absence of a report as safe water quality, or historical ecology as current conditions.

The first usable release is deliberately narrow: invite-only accounts, five-river station catalogue, centrally collected level/flow observations where sources permit, favourites, offline-capable fishing-diary logging, private sync, export and deletion. Pollution, ecology, clubs and catch aggregation are later work, not placeholders presented as features.

## Proposed release architecture

The diagram describes a future release. Scheduled ingestion, shared database reads, public hosting and email delivery are still planned.

```text
PWA (HTML, CSS, JavaScript)   -- HTTPS + JWT --> Supabase Auth + Postgres
       | IndexedDB outbox                              | RLS
       |                                               |
       +-------------------- shared read API ----------+-- curated environmental data

GitHub Actions (Python collectors, scheduled) -- service key --> central ingest + validation
GitHub Pages (static PWA only)                                  Resend SMTP (auth + monthly backups)
```

- **Frontend:** a static JavaScript PWA, deployed publicly from a source repository containing no personal data or secrets. GitHub Pages is appropriate because it serves static files; the application logic calls Supabase directly using only the publishable/anon key. A static host cannot hold the Supabase service-role key.
- **Identity and private data:** Supabase Auth with email/password and `profiles.display_name`, backed by Postgres. Authentication and authorisation are separate: Row Level Security (RLS) is the final enforcement point for every private table.
- **Shared data:** Python collectors run centrally in GitHub Actions and write only curated, provenance-preserving observations to Supabase. The browser never downloads independently from environmental suppliers and never receives the service key.
- **Offline:** an IndexedDB outbox holds minimally required unsynchronised diary operations, keyed by client UUID and synchronised idempotently after authentication returns. Sync is HTTPS/JWT-protected, but browser local data relies on device security; logout provides an explicit local-data wipe.
- **Email:** use custom SMTP through Resend only after a verified sender identity exists. This enables real invite and password-recovery messages plus one monthly backup and one summary per opted-in user.

This design is multi-user from its first migration, while remaining small: no custom server, no queues, no real-time subscriptions, no club model, and no geospatial river-network analysis in v1.

## Relational design

[The current diary migration](supabase/migrations/202612280001_private_diary.sql) creates only `profiles`, `favourites` and `fishing_trips`. Trips store location and catch details directly. Favourites use a station key from the snapshot. Authenticated users have no `UPDATE` grant on trips.

The lists below describe proposed tables and changes to existing columns.

### Proposed shared environmental schema

- `rivers(id, name, waterbody_id, geometry, active)`
- `stations(id, provider, provider_station_id, river_id, name, latitude, longitude, variables, active)`
- `observations(station_id, observed_at, variable, value, unit, quality_code, source_url, ingested_at, primary key (station_id, observed_at, variable))`
- `observation_rollups(station_id, bucket_start, bucket, variable, min_value, max_value, mean_value, sample_count)`
- `data_sources(id, provider, licence, terms_url, checked_at)` and `pipeline_runs(...)`

Environmental observations are append/upsert data with source identifiers, original timestamps and units. Shared tables are read-only to the client; the pipeline service role is the sole writer.

### Proposed private schema

- `profiles(id references auth.users on delete cascade, display_name, email_backup_opt_in, ...)`
- `invites(id, email, token_hash, invited_by, expires_at, accepted_at, revoked_at)`
- `favourites(user_id, station_id, primary key (user_id, station_id))`
- `fishing_locations(id, user_id, river_id, name, geometry, privacy_level)`
- `fishing_trips(id, user_id, location_id, started_at, ended_at, notes, client_id, created_at, updated_at, deleted_at)`
- `trip_catches(id, trip_id, species, count, size_mm, method, fly, ...)`
- `trip_environment_context(trip_id, observation_id, variable, observed_at, value, unit, source_url)`
- `backup_deliveries(id, user_id, period_start, period_end, provider_message_id, status, sent_at)`

Personal locations, trips, catches, favourites, preferences, exports and backup-delivery records are never placed in a public repository, public workflow log or shared-data table. `on delete cascade` provides complete removal of private rows when an account is deleted.

## Planned release security model

1. Public sign-up is disabled. An administrator creates a single-use, expiry-limited invite for a specified email; an authenticated server-side/Edge Function uses the Supabase Admin API to issue the invitation. The service-role key never reaches the PWA.
2. The profile trigger creates `profiles.id = auth.users.id`; the client can update its display name but cannot choose another user ID.
3. Every private exposed table has RLS enabled, explicit `authenticated` grants and separate `SELECT`, `INSERT`, `UPDATE` and `DELETE` policies based on `(select auth.uid()) = user_id`. Inserts use `WITH CHECK`; updates use both `USING` and `WITH CHECK` so ownership cannot be reassigned.
4. Every `user_id` policy column has a leading b-tree index. Client filtering is never treated as access control.
5. Data export and account deletion run through authenticated Edge Functions. Export returns the requesting account's profile/diary/favourites in JSON and CSV; deletion requires an explicit confirmation, revokes sessions and invokes privileged deletion so cascading removes private data.
6. Supabase SQL migrations include pgTAP RLS tests using two fixture users. Tests must prove user A cannot select, insert for, update or delete user B's records, including indirect access through locations, catches and views.

Future groups and clubs require new membership tables and separate RLS policies. They must not weaken the individual-owner policy; no group feature is in the first release.

## Provider fit, limits and scaling thresholds

Limits are checked on 15 December 2026 and must be rechecked before signup/deployment.

| Provider | Free capability relevant here | Initial use and guardrail | Escalation point |
|---|---|---|---|
| Supabase | 500 MB database quota/project; 1 GB storage; 50,000 MAU; 10 GB total egress (5 GB cached + 5 GB uncached); 500,000 Edge Function invocations; free projects may pause after a week of inactivity | One project, client-side RLS, no image uploads in v1. Keep database below 250 MB and egress below 5 GB/month; daily pipeline health check also prevents an unnoticed paused project. | Sustained database growth past 250 MB, egress above 5 GB/month, or need for managed backup/SLA: budget from £25/month for Supabase Pro. |
| GitHub Pages | Static public site from a public Free repository; 100 GB/month soft bandwidth limit | Hosts only compiled PWA. No diary data, environment secrets or database dump in the repository/site artifact. | It is not a backend; move only if static bandwidth or hosting needs exceed its limits. |
| GitHub Actions | Public-repository Actions minutes are free; private Free plan includes 2,000 minutes/month. Scheduled jobs can be delayed and inactive public repositories can have schedules disabled after 60 days. | Start hourly or two-hourly, off the top of the hour. Target under 1,000 runner minutes/month; include a health timestamp in the app and a manual workflow dispatch. | If collector runtime approaches the allowance or timing must be guaranteed, use a paid scheduler/worker. |
| Resend | 3,000 emails/month, 100/day, three domains on Free | Ten users receiving at most two monthly emails plus occasional auth messages is well within quota. Use idempotency keys for backup delivery. | More than 100/day, 3,000/month, or a need for stronger delivery support: budget from $20/month. |

The database rather than user count is the first likely limit. Avoid retaining every 15-minute value indefinitely: keep raw values for 90 days, hourly rollups for two years and daily/monthly rollups beyond that, subject to source terms and product needs. With an initial ceiling of two stations per river and three variables, this retains roughly 260,000 raw values (90 days) plus 460,000 hourly values (two years), before indexes. It is a planning estimate, not a quota guarantee; measure actual row size after the data audit and enforce retention before reaching 250 MB.

Custom SMTP is a deployment prerequisite. Supabase's built-in free email service is limited to organisation team addresses and two messages/hour; it is not suitable for a dad/friends invite flow. Resend itself can be free, but a verified sending domain may create a separate domain-registration cost. If there is no existing domain, keep the application in closed testing and provide manual exports rather than misrepresenting it as zero-cost email-backed production.

## Monitoring and cost controls

- A scheduled pipeline writes `pipeline_runs` with source response status, rows read/upserted/rejected, duration and newest source timestamp. The PWA displays source timestamps and stale-data warnings.
- A daily health workflow checks recent successful ingestion, database size, rollup retention, Supabase egress/storage dashboards, Actions minute consumption and Resend delivery/quota dashboards. It opens a private issue or sends an administrator notification only after a provider is configured.
- Hard budget policy: do not add a card, enable overage, upgrade a provider or send marketing mail without explicit approval. Keep provider dashboard screenshots/values in a private operations log, not the public app.
- Environmental API rate limits and redistribution terms are an audit item per source. Cache centrally, use conditional/reduced fetches where allowed, and retain source attribution.

## Phased delivery

### Phase 0 — foundation and data audit

- Create a separate private repository/folder and establish migrations, test database and local PWA build.
- Audit live availability, variables, historic coverage, terms and station metadata for the five Salisbury rivers before designing cards or claims.
- Build the station catalogue and a source/provenance register. No fake fallback data.

### Phase 1 — shared river conditions MVP

- Implement Python collector(s), idempotent validation/upserts, raw/rollup retention and stale-data logic for real river level and flow data.
- Build an installable, mobile-first conditions view with station selection, time-window charts and source timestamps.
- Add tests for parsing, units, timestamp handling, retry/idempotency and stale state.

### Phase 2 — secure private diary MVP

- Configure custom SMTP, invite-only accounts and display names.
- Add profiles, favourites, locations, trips and catches with RLS/pgTAP isolation tests.
- Add IndexedDB outbox, idempotent sync, conflict UI, export and complete account deletion.
- Attach available historical environment observations to a trip while preserving source/time metadata.

### Phase 3 — backups, personal statistics and operations

- Generate monthly JSON/CSV diary backups and summaries for opted-in accounts; log delivery idempotently.
- Add personal catch-per-unit-effort and seasonal summaries with transparent denominators and no causal claims.
- Enable dashboards/alerts for provider limits and run recovery/export exercises.

### Later, only after data and privacy review

- Water quality, ecology and overflow layers, each visibly labelled by measurement/report type, recency and limitation.
- River-network topology for upstream/downstream overflow context; never use straight-line distance as a hydrological proxy.
- Clubs, private groups, shared observations and opt-in anonymised aggregate statistics, implemented with new consent, membership and RLS design.
