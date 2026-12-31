# 2CI Data Model v1

What the v1 app reads and writes after migration 0003. `data-model-v0.md` is the earlier contract.

## Who can do what

Every action checks a permission, not a role. `role_permissions` maps each role (member, council, admin) to permissions, and `has_permission(text)` answers for the signed-in member. In v1 Council has exactly the Member permissions; giving Council something different later means adding or removing rows, with no code changes. The app reads its own list once with `my_permissions()`.

| Permission | Member | Council | Admin |
|---|---|---|---|
| directory.read, feed.read, feed.post, feed.reply, cohort.read, cohort.post, profile.edit | yes | yes | yes |
| feed.announce, feed.moderate, cohort.read_all, cohort.post_all | | | yes |

A deactivated member (`is_active = false`) loses every permission immediately, even with a valid session.

## Tables the app writes

| Table | What a member can do |
|---|---|
| member_profiles | Edit their own name, title, company, city, state, county, coordinates, function, headline, links, photo URL, onboarding date. Not role, cohort, email, active flag, area, or last active. |
| member_phones | Set their own phone and "hide my phone". Others see a phone unless it is hidden; admins always do. |
| member_affinity_labels | Add or remove their own challenge picks (at most 2). |
| member_goals | Add or remove their own goals (at most 3). |
| feed_posts | Post to the main feed (`cohort_id` null) or their own cohort's private space; edit and delete their own. Admins can post announcements and delete anything. |
| feed_replies | Reply to any post they can read; edit and delete their own. |
| notification_preferences | One row per push type they turned off or on: new_posts, replies, cohort_posts, announcements, events, one_on_ones (0011). No row means on. |
| event_rsvps | Answer Going or Can't make it (or take it back) for a published, upcoming, RSVP-enabled event meant for them (0011). They see everyone's answers for events they can see. |
| member_feedback | Send a note (body, source `menu` or `shake`, screen, app and OS version, device) as themselves while active; read only what they sent. Status (`new`, `seen`, `done`) is set by admins in the portal. |
| device_tokens | Register and remove their own phone through `register_device` and `unregister_device`; read only their own. |
| avatars bucket | Upload to `avatars/<member_profile_id>/…` only. |

## Functions the app calls

- `claim_my_profile()` after sign-in: links the login to the pre-seeded profile with the same email, if a trigger has not already done it. Returns the profile id.
- `record_activity(kind)` (0006): the app reports a real visit (`visit`: opened a post or profile, stayed 30 seconds, or did anything), plus `post_opened`, `profile_viewed`, and `profile_edited`. Stored as a count per member, day, and kind in `member_daily_activity` (admins read; nobody writes directly). Never which post or whose profile. A visit also sets `last_active_at` and records the day in `member_activity`. `touch_last_active()` is now a no-op kept for old builds: opening the app no longer counts on its own.
- `my_permissions()`: the signed-in member's permissions.
- `request_one_on_one_sync()` (0011): asks the portal to pull Mark's Calendly now, at most once a minute per member. The app calls it after the member closes the booking page.

## Cohorts

Keyed by `number` (Charlotte repeats). Dates are optional, so future cohorts can be added before dates are set.

## Push notifications (0005)

Triggers on `feed_posts` and `feed_replies` queue one row per recipient in `push_outbox` (server only), skipping the author, inactive members, members with no phone registered, and anyone who switched that topic off. Announcements go to everyone, the sender included (0007); any post in a cohort space goes to that cohort; a regular main-feed post goes to everyone but its author as `new_posts` (0008); a reply goes to the post's author. Pushes never cross between the real and sample networks.

`announcements` holds drafts and scheduled announcements from the portal (admins only). `publish_announcement(id)` turns one into a feed post, which queues the pushes. A pg_cron job, `2ci-push-jobs`, runs `run_push_jobs()` every minute: it publishes due announcements and calls the portal's `/api/push/drain` with the Vault secrets `push_drain_url` and `push_drain_secret`. The portal holds the Apple key and delivers.

## App Review sample network (0008)

Apple's reviewer signs in as `appreview@the2ci.com` (password login, that address only) to a made-up network: 7 sample members, one sample cohort ("Austin Feb 2026", number 2), and a few posts and replies. Profiles and cohorts carry `is_sample`; a restrictive select policy on every member-facing table keeps each side to its own world, so the reviewer never sees real members and real members never see the sample. Pushes stay in the author's world. The portal reads with the secret key, so it filters `is_sample = false` itself and never shows the sample network.

- Content lives in `supabase/sandbox/review_sandbox_seed.sql`. Re-run it before each submission to refresh the dates; it keeps the reviewer's profile so their login stays linked.
- The login is created by hand in Supabase (Authentication, Users, Add user, with a password and auto-confirm), after the seed has run, so the link trigger finds the profile.
- To remove it all: `delete from member_profiles where is_sample; delete from cohorts where is_sample;` and delete the login.

## Account deletion requests (0008)

Settings has "Ask to delete my account". It sends a feedback note with source `account_deletion`, which the portal's Feedback page labels "asked to delete their account". The app promises removal within 7 days and an email when it's done; an admin does it by hand.

## Metro areas (0009)

`member_profiles.area` is filled by a trigger from the Census Bureau's July 2023 metro-area lists (tables `metro_areas`, `metro_counties`, `metro_cities`): the county the app saved with the city wins, then the city if it is a principal city of a metro area, else it stays empty and the app shows the city. Micropolitan areas don't count. The portal clears `county` when an admin types a new city. To refresh the lists, regenerate the inserts from the Census delineation files (lists 1 and 2) in a new migration.

## Events, monthly cohort calls, and 1:1s (0011)

`events` holds every network event: kind (`cohort_session`, `cohort_call`, `open_circle`, `dinner`, `gathering`, `other`), title, details, start and end, the zone it happens in, all-day, place, address, optional https video link, RSVP on or off, and status (`draft`, `published`, `cancelled`). Admins add them in the portal. Who an event is for: `for_everyone`, or rows in `event_audiences`, each exactly one of a cohort, a metro area, the Council, or a named member. `event_is_for(event, member)` decides; members read only published or cancelled events meant for them, in their own (real or sample) world. Admins see all.

Pushes (topic `events`, carrying `event_id`): publishing an upcoming event notifies its audience ("New event: …"), a new start time notifies them again ("New time: …"), and cancelling notifies them ("Cancelled: …"). Past events, title edits, and anything done in quiet mode (`twoci.quiet_events`) never push.

Monthly cohort calls: `event_series` holds one active pattern per cohort (which week, which weekday, time, length, zone, video link, start and end dates). `sync_event_series(series)` keeps six months of `cohort_call` events made from it, quietly. When Mark moves or cancels one month by hand, that event is marked `series_override` and is never remade; members get the usual New time or Cancelled push. A pg_cron job, `2ci-event-series`, tops the series up daily.

1:1s with Mark: `app_settings` holds the Calendly booking link (members can read it), the nudge interval in days (`one_on_one_nudge_days`, default 90, 0 turns it off), and `one_on_one_nudge_since`. The portal's `/api/calendly/sync` (pg_cron `2ci-calendly-sync`, every 15 minutes, needs `CALENDLY_TOKEN` in Vercel) copies Mark's coaching sessions into `one_on_ones`, matched to members by invitee email; members read only their own. `queue_one_on_one_nudges()` (pg_cron `2ci-one-on-one-nudges`, daily) sends "Time for a catch-up?" (topic `one_on_ones`, carrying the booking link as `url`) to members with no 1:1 in the interval, at most once per interval. Admins, sample members, and members with no phone registered are never nudged. Council books a meeting instead of coaching (0026): `one_on_one_council_url` holds their link (empty turns it off), each member can read only the link for their role, the nudge opens it, and the sync copies that meeting type for Council only.

The App Review seed adds three sample events with RSVPs.

## Extra emails (0012)

`member_emails` holds up to 3 more addresses per member. The app's `add_my_email(email)` adds one (or re-sends the link for one still waiting, at most once a minute) and kicks the portal's `/api/emails/confirmations`, which emails a one-time link from hello@the2ci.com through Resend (`RESEND_API_KEY` in Vercel) and keeps only the token's sha256. The link opens `admin.the2ci.com/confirm-email`, where the member taps Confirm (opening the page alone changes nothing, since mail scanners open links). Links last 7 days. A pg_cron job, `2ci-email-confirmations`, retries every 10 minutes. Admins add extras on the member's portal page, confirmed at once.

Everyone sees confirmed extras; a member also sees their own pending ones and can delete their own. No address can be anyone's main email or another member's extra. Extras never sign anyone in. The Calendly sync matches bookings on confirmed extras as well as main emails.

## Referrals (0013)

Each member gets a personal link, `go.the2ci.com/<slug>`, made from their first name the first time they open "Refer a friend" in the app (`my_referral_slug()`). A taken name gets the last initial ("amber-k"), then a number. The portal answers the go.the2ci.com host: `proxy.ts` rewrites `go.the2ci.com/<slug>` to `/r/<slug>`, which records a `clicked` event (skipping link-preview bots and prefetches) and redirects to the2ci.com with `utm_source=2ci-member&utm_medium=referral`. An unknown slug still lands on the2ci.com.

The app calls `record_referral_share(channel)` after a member sends a text, an email, or opens the share sheet (`messages`, `email`, `share_sheet`). Sample members' shares aren't counted. Members read only their own link and never read `referral_events`; the portal's Referrals page reads everything with the secret key. Friends' details are never stored.

## More than one cohort (0014)

`member_cohorts` lists every cohort a member is in; a Council member can be in several. They're a full member of each: its private space (feed_posts policies use `in_my_cohort()`), its pushes, and its events and monthly calls (`event_is_for`). `member_profiles.cohort_id` stays as their lowest-numbered cohort so older app builds keep working. The portal saves cohorts with `set_member_cohorts(profile, cohorts[])`, which also sets `cohort_id`; changing `cohort_id` directly moves the member out of the old cohort and into the new one.

## LinkedIn photo (0016)

"Use my LinkedIn photo" in the app calls `start_linkedin_photo()` for a one-time code (15 minutes, one use, kept in `linkedin_photo_requests`), then opens LinkedIn's OpenID sign-in (scopes `openid profile`) with it. LinkedIn returns to the portal's `/api/linkedin/callback`, which swaps the code for a token with `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` (Vercel), reads `picture` from LinkedIn's userinfo, saves it to `avatars/<profile>/avatar.jpg`, updates `avatar_url`, and sends the member back to `twoci://linkedin?result=…`. Nothing else from LinkedIn is stored.
