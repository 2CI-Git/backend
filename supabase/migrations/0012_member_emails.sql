-- 0012: extra emails on a member's profile.
--
-- A member can add up to 3 more email addresses (a work address, a personal
-- one). Each counts only after they tap the link emailed to it. Confirmed
-- extras show on the profile for every member, and Calendly bookings match
-- on them as well as on the main email. Extras never sign anyone in.
--
-- The portal sends the confirmation emails: add_my_email() kicks
-- /api/emails/confirmations, which makes a one-time token, keeps only its
-- hash here, and emails the link. Admins add extras in the portal, already
-- confirmed.

create table public.member_emails (
    id uuid primary key default gen_random_uuid(),
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    email text not null check (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and email = lower(email)),
    confirmed_at timestamptz,
    -- sha256 (hex) of the token in the emailed link. Cleared once confirmed.
    confirm_token_hash text,
    -- When the link went out; null means it still needs sending. Links last 7 days.
    confirm_sent_at timestamptz,
    added_by uuid references public.member_profiles (id) on delete set null,
    created_at timestamptz not null default now()
);

create unique index member_emails_email_key on public.member_emails (email);
create index member_emails_member_idx on public.member_emails (member_profile_id);
create unique index member_emails_token_key on public.member_emails (confirm_token_hash) where confirm_token_hash is not null;

alter table public.member_emails enable row level security;
revoke all on public.member_emails from anon, authenticated;
grant select, delete on public.member_emails to authenticated;

-- Everyone in the network sees confirmed extras; a member also sees their own
-- pending ones. Admins see all.
create policy member_emails_read on public.member_emails for select to authenticated
    using (
        public.is_active_member()
        and (confirmed_at is not null or member_profile_id = public.current_profile_id() or public.is_admin())
    );
create policy member_emails_delete_own on public.member_emails for delete to authenticated
    using (member_profile_id = public.current_profile_id());
create policy sample_world on public.member_emails as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));

-- An extra can't be anyone's main email, including the member's own.
create or replace function public.check_member_email()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
    new.email := lower(btrim(new.email));
    if exists (select 1 from public.member_profiles where lower(email) = new.email) then
        raise exception 'That email is already on a 2CI profile.' using errcode = '23505', hint = '2ci';
    end if;
    return new;
end;
$$;

create trigger member_emails_check before insert or update of email on public.member_emails
    for each row execute function public.check_member_email();

-- Asks the portal to send any confirmation emails that are waiting.
create or replace function public.kick_email_confirmations()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    drain_url text;
    drain_secret text;
begin
    if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
        return;
    end if;
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_url'$q$ into drain_url;
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_secret'$q$ into drain_secret;
    if drain_url is null or drain_secret is null then
        return;
    end if;
    execute $q$select net.http_post(url := replace($1, '/api/push/drain', '/api/emails/confirmations'), body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || $2),
        timeout_milliseconds := 10000)$q$
    using drain_url, drain_secret;
end;
$$;

-- The app's "Add email". Adding an address that is already waiting sends the
-- link again (at most once a minute). Returns the row's id.
create or replace function public.add_my_email(p_email text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
    clean text := lower(btrim(coalesce(p_email, '')));
    existing public.member_emails;
    new_id uuid;
begin
    if me is null or not public.is_active_member() then
        raise exception 'Only active members can add an email.' using errcode = '42501', hint = '2ci';
    end if;
    if clean !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(clean) > 254 then
        raise exception 'That doesn''t look like an email address.' using errcode = '22023', hint = '2ci';
    end if;

    select * into existing from public.member_emails where email = clean;
    if found then
        if existing.member_profile_id <> me then
            raise exception 'That email is already on a 2CI profile.' using errcode = '23505', hint = '2ci';
        end if;
        if existing.confirmed_at is null and (existing.confirm_sent_at is null or existing.confirm_sent_at < now() - interval '1 minute') then
            update public.member_emails set confirm_sent_at = null where id = existing.id;
            perform public.kick_email_confirmations();
        end if;
        return existing.id;
    end if;

    if (select count(*) from public.member_emails where member_profile_id = me) >= 3 then
        raise exception 'You can add up to 3 extra emails.' using errcode = '22023', hint = '2ci';
    end if;

    insert into public.member_emails (member_profile_id, email, added_by)
    values (me, clean, me)
    returning id into new_id;
    perform public.kick_email_confirmations();
    return new_id;
end;
$$;

revoke execute on function public.check_member_email() from public, anon, authenticated;
revoke execute on function public.kick_email_confirmations() from public, anon, authenticated;
revoke execute on function public.add_my_email(text) from public, anon;
grant execute on function public.add_my_email(text) to authenticated;

-- Catches anything a kick missed (the portal was redeploying, say).
do $$
begin
    if to_regnamespace('cron') is not null then
        perform cron.unschedule(jobid) from cron.job where jobname = '2ci-email-confirmations';
        perform cron.schedule('2ci-email-confirmations', '*/10 * * * *',
            $job$select public.kick_email_confirmations()
                 where exists (select 1 from public.member_emails where confirmed_at is null and confirm_sent_at is null)$job$);
    end if;
end;
$$;
