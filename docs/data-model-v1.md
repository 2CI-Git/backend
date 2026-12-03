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
| notification_preferences | One row per push type they turned off or on: replies, cohort_posts, announcements. No row means on. |
| member_feedback | Send a note (body, source `menu` or `shake`, screen, app and OS version, device) as themselves while active; read only what they sent. Status (`new`, `seen`, `done`) is set by admins in the portal. |
| avatars bucket | Upload to `avatars/<member_profile_id>/…` only. |

## Functions the app calls

- `claim_my_profile()` after sign-in: links the login to the pre-seeded profile with the same email, if a trigger has not already done it. Returns the profile id.
- `touch_last_active()` on open and foreground: sets `last_active_at` and records today in `member_activity`, which drives weekly active members.
- `my_permissions()`: the signed-in member's permissions.

## Cohorts

Keyed by `number` (Charlotte repeats). Dates are optional, so future cohorts can be added before dates are set.
