# Chalkstream Watch roadmap

What works today, what is unfinished and what might come later. See [README.md](README.md) to run the project and [DATA_AUDIT.md](DATA_AUDIT.md) for the gauges and their limitations.

## Live now: river conditions

The [public page](https://charliercooper00.github.io/chalkstream-watch/) shows 26 measures across seven rivers: the Hampshire Avon, Nadder, Wylye, Bourne, Ebble, Test and Itchen.

- A Python collector runs hourly in GitHub Actions and publishes a JSON snapshot with the site on GitHub Pages. No database is involved.
- Levels and flows can be charted over 24 hours, 7 days or 28 days. The Avon, Nadder and Bourne also have daily mean flows.
- If a gauge cannot be refreshed, its last reading is kept and labelled. The page warns when the whole snapshot is more than six hours old.
- A web app manifest and service worker let the page be added to a home screen and opened from a saved copy when offline. This works on a real phone.

## Built but switched off: private diary

The code covers sign-in, favourite stations and a trip log, backed by Supabase. Trips saved offline wait in an IndexedDB outbox and sync later, even if the login expired in the meantime. Trips can be deleted and exported. The published site keeps all of this disabled.

[The migration](supabase/migrations/202612280001_private_diary.sql) creates `profiles`, `favourites` and `fishing_trips`. Row-level security limits each account to its own rows. It has been applied to a test project with public sign-up turned off, where selected cross-user checks passed.

To finish before anyone uses it for real records:

- Apply [the second migration](supabase/migrations/202612300001_trip_times_and_rivers.sql) to the test project. It adds the Test and Itchen and optional trip times.
- Test real network loss on a phone, several devices, invitation emails and two accounts through the API.
- Add trip editing and account deletion.
- Set up an email sender for invitations and password resets. Supabase's built-in email service is not suitable for inviting people outside the project team.

## Next, once the diary is reliable

- Attach the river conditions at the time to each trip, keeping the source and observation time.
- Email diary backups and simple personal summaries to people who opt in.
- Store longer histories. The EA flood-monitoring API only offers recent readings, so anything beyond 28 days needs its own storage and a retention limit.

## Possible later work

- Water quality, ecology and storm overflow layers. Each would need its own review of source, licence, age and limitations.
- Upstream and downstream context based on the river network, not straight-line distance.
- Shared or group records, which would need new consent and access rules.

## Principles

- The app is not a safety service. It will not present overflow reports as measured pollution, or a lack of reports as safe water.
- Missing readings are shown as missing, never estimated.
- Personal records stay out of the public repository, workflow logs and shared river data.
- Browser code uses only a publishable Supabase key.
