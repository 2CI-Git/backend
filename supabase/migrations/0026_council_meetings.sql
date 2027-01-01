-- 0026: Council books a meeting with Mark, not coaching. (Mark, 31 Dec 2026)
--
-- Council members don't get coaching sessions. They book Mark's General
-- Meeting instead, so there are now two booking links, and each member can
-- read only their own:
--   * one_on_one_booking_url   members and admins (2CI Coaching Session)
--   * one_on_one_council_url   Council (General Meeting)
-- The 1:1 nudge opens the right one. An empty Council link turns booking and
-- nudges off for the Council only.
--
-- App 1.0.1 looks only for the first link, and calls it a coaching session.
-- The Council can't read it any more, so 1.0.1 shows them no booking card.
-- 1.0.2 reads the Council link and says "meeting".
--
-- Run this before merging the portal change that goes with it.

begin;

insert into public.app_settings (key, value) values
    ('one_on_one_council_url', to_jsonb('https://calendly.com/mark-zvgg/introduction'::text))
on conflict (key) do nothing;

create or replace function public.is_council()
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_profiles
        where user_id = auth.uid() and role = 'council' and is_active
    );
$$;

revoke execute on function public.is_council() from public, anon;
grant execute on function public.is_council() to authenticated;

-- Everything else in app_settings stays portal-only.
drop policy app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to authenticated
    using (
        public.is_active_member()
        and key = case when public.is_council() then 'one_on_one_council_url' else 'one_on_one_booking_url' end
    );

-- 0011's nudge, with the link that fits the member's role.
create or replace function public.queue_one_on_one_nudges()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n_days int := coalesce((select (value #>> '{}')::int from public.app_settings where key = 'one_on_one_nudge_days'), 0);
    since date := coalesce((select (value #>> '{}')::date from public.app_settings where key = 'one_on_one_nudge_since'), current_date);
    member_link text := coalesce((select value #>> '{}' from public.app_settings where key = 'one_on_one_booking_url'), '');
    council_link text := coalesce((select value #>> '{}' from public.app_settings where key = 'one_on_one_council_url'), '');
    queued int;
begin
    if n_days <= 0 then
        return 0;
    end if;

    with due as (
        select m.id, case when m.role = 'council' then council_link else member_link end as link
        from public.member_profiles m
        where m.is_active and not m.is_sample and m.role <> 'admin'
          and m.user_id is not null
          and case when m.role = 'council' then council_link else member_link end <> ''
          and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
          and not exists (
              select 1 from public.notification_preferences np
              where np.member_profile_id = m.id and np.type = 'one_on_ones' and not np.push_enabled)
          and not exists (
              select 1 from public.one_on_ones o
              where o.member_profile_id = m.id and o.status = 'active'
                and o.starts_at > now() - make_interval(days => n_days))
          and not exists (
              select 1 from public.one_on_one_nudges x
              where x.member_profile_id = m.id and x.sent_at > now() - make_interval(days => n_days))
          and greatest(since, coalesce(m.onboarding_completed_at::date, since)) <= current_date - n_days
    ), sent as (
        insert into public.one_on_one_nudges (member_profile_id) select id from due returning member_profile_id
    )
    insert into public.push_outbox (member_profile_id, topic, title, body, url)
    select s.member_profile_id, 'one_on_ones', 'Time for a catch-up?',
           'It’s been a while since your last 1:1 with Mark. Grab a time that works for you.', due.link
    from sent s join due on due.id = s.member_profile_id;
    get diagnostics queued = row_count;
    return queued;
end;
$$;

notify pgrst, 'reload schema';

commit;
