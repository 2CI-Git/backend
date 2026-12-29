-- 0025: Did the reminder work? (Mark, 29 Dec 2026)
--
-- The portal already shows how many pushes were sent and opened. This adds
-- what came next, for the reminders that ask a member to do something:
--   * 1:1 nudges                 -> booked a 1:1 within 14 days
--   * "Are you coming?"          -> answered, going or not, before the event
--   * Find a time reminders      -> answered the poll
--     (the "closes tomorrow" push and the portal's Nudge button)
-- Reminders that ask for nothing (the day before, an hour before) aren't
-- counted, and neither are the first announcements of an event or poll.
--
-- Totals only: reminder_outcomes() never says who was reminded or who acted.
-- Admins and the sample network are left out.
--
-- Run this before merging the portal change that goes with it.

begin;

-- When the session was booked, from Calendly. The portal's next sync (every 15
-- minutes) fills it in for sessions already here.
alter table public.one_on_ones add column booked_at timestamptz;

-- True on a Find a time push sent from the portal's Nudge button.
alter table public.push_outbox add column is_nudge boolean not null default false;

-- 0019's poll push, now marking nudges. Only nudge_time_poll() asks for
-- the unanswered alone.
create or replace function public.queue_time_poll_push(p_poll uuid, p_title text, p_body text, only_unanswered boolean)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n int;
begin
    insert into public.push_outbox (member_profile_id, topic, title, body, poll_id, is_nudge)
    select m.id, 'polls', public.push_snippet(p_title, 80), public.push_snippet(p_body), p_poll, only_unanswered
    from public.member_profiles m
    where m.id = any (public.time_poll_recipients(p_poll, only_unanswered))
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and public.push_topic_on(m.id, 'polls');
    get diagnostics n = row_count;
    return n;
end;
$$;

-- For the portal's Insights: reminders that reached a phone in the last p_days
-- New York days, how many were followed by what they asked for, and how many
-- people still have time to do it.
create or replace function public.reminder_outcomes(p_days int default 90)
returns table (reminder text, reminded bigint, acted bigint, still_open bigint)
language sql stable security definer
set search_path = public
as $$
    with sent as (
        select o.*
        from public.push_outbox o
        join public.member_profiles m on m.id = o.member_profile_id and not m.is_sample and m.role <> 'admin'
        where o.topic in ('one_on_ones', 'event_reminders', 'polls')
          and o.sent_at is not null
          and coalesce(o.delivered, o.last_error is null)
          and (o.sent_at at time zone 'America/New_York')::date
              > (now() at time zone 'America/New_York')::date - p_days
    ),
    one_on_ones as (
        select 'one_on_ones'::text as reminder,
               -- A session cancelled later still counts: the member did book.
               -- Only the latest nudge before a booking gets the credit.
               exists (
                   select 1 from public.one_on_ones b
                   where b.member_profile_id = s.member_profile_id
                     and b.booked_at >= s.created_at
                     and b.booked_at < s.created_at + interval '14 days'
                     and not exists (
                         select 1 from sent later
                         where later.topic = 'one_on_ones'
                           and later.member_profile_id = s.member_profile_id
                           and later.created_at > s.created_at
                           and later.created_at <= b.booked_at)) as did,
               s.created_at + interval '14 days' > now() as in_time
        from sent s
        where s.topic = 'one_on_ones'
    ),
    -- Only "Are you coming?" carries the answer buttons (0019).
    events as (
        select 'events'::text,
               exists (
                   select 1 from public.event_rsvps r
                   where r.event_id = e.id and r.member_profile_id = s.member_profile_id
                     and r.created_at >= s.created_at and r.created_at < e.starts_at),
               e.starts_at > now()
        from sent s
        join public.events e on e.id = s.event_id and e.status <> 'cancelled'
        where s.topic = 'event_reminders' and s.category = 'event_rsvp'
    ),
    -- A member reminded twice about one poll counts once, from the first.
    poll_firsts as (
        select s.poll_id, s.member_profile_id, min(s.created_at) as first_at
        from sent s
        where s.topic = 'polls' and s.poll_id is not null
          and (s.is_nudge or exists (
              -- Logged in the same transaction, so the times match exactly.
              select 1 from public.push_reminders_sent l
              where l.kind = 'poll_closing' and l.subject_id = s.poll_id
                and l.member_profile_id = s.member_profile_id and l.sent_at = s.created_at))
        group by s.poll_id, s.member_profile_id
    ),
    polls as (
        select 'polls'::text,
               exists (
                   select 1 from public.time_poll_answers a
                   where a.poll_id = p.id and a.member_profile_id = f.member_profile_id
                     and a.created_at >= f.first_at),
               p.status = 'open' and p.closes_on >= (now() at time zone 'America/New_York')::date
        from poll_firsts f
        join public.time_polls p on p.id = f.poll_id and p.status <> 'cancelled'
    ),
    every_one as (
        select * from one_on_ones union all select * from events union all select * from polls
    )
    select k.reminder, count(x.did), count(*) filter (where x.did), count(*) filter (where not x.did and x.in_time)
    from (values ('one_on_ones'), ('events'), ('polls')) k (reminder)
    left join every_one x on x.reminder = k.reminder
    group by k.reminder;
$$;

revoke execute on function public.reminder_outcomes(int) from public, anon, authenticated;
grant execute on function public.reminder_outcomes(int) to service_role;

notify pgrst, 'reload schema';

commit;
