-- 0013: referrals.
--
-- Each member gets a personal link, go.the2ci.com/<slug>, made from their
-- first name the first time they open "Refer a friend". The portal's
-- redirect counts each click (skipping link-preview bots) and sends the
-- friend to the2ci.com. The app records each share and which way it went
-- (text, email, or the share sheet). Admins see it all on the portal's
-- Referrals page. Friends' details are never stored.

create table public.referral_links (
    member_profile_id uuid primary key references public.member_profiles (id) on delete cascade,
    slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
    created_at timestamptz not null default now()
);

create table public.referral_events (
    id bigint generated always as identity primary key,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    kind text not null check (kind in ('shared', 'clicked')),
    -- For shares: messages, email, or share_sheet. Empty for clicks.
    channel text not null default '' check (channel in ('', 'messages', 'email', 'share_sheet')),
    created_at timestamptz not null default now()
);

create index referral_events_member_idx on public.referral_events (member_profile_id, created_at desc);

alter table public.referral_links enable row level security;
alter table public.referral_events enable row level security;
revoke all on public.referral_links, public.referral_events from anon, authenticated;
grant select on public.referral_links to authenticated;

-- A member reads only their own link. The portal reads everything with the
-- secret key.
create policy referral_links_own on public.referral_links for select to authenticated
    using (member_profile_id = public.current_profile_id());

-- "amber", or "amber-k" when another Amber has it, then "amber-k2" and on.
create or replace function public.referral_slug_for(p_profile uuid)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare
    full_name text := (select name from public.member_profiles where id = p_profile);
    parts text[];
    base text;
    candidate text;
    n int := 2;
begin
    parts := regexp_split_to_array(
        btrim(regexp_replace(lower(translate(coalesce(full_name, ''),
            'áàâäãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy')), '[^a-z0-9 ]', '', 'g')),
        '\s+');
    base := left(coalesce(nullif(parts[1], ''), 'friend'), 30);
    candidate := base;
    if exists (select 1 from public.referral_links where slug = candidate) and array_length(parts, 1) > 1 then
        candidate := base || '-' || left(parts[array_length(parts, 1)], 1);
    end if;
    while exists (select 1 from public.referral_links where slug = candidate) loop
        candidate := (case when array_length(parts, 1) > 1 then base || '-' || left(parts[array_length(parts, 1)], 1) else base end) || n;
        n := n + 1;
    end loop;
    return candidate;
end;
$$;

-- The app's "Refer a friend": the member's slug, made on first use.
create or replace function public.my_referral_slug()
returns text
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
    found_slug text;
begin
    if me is null or not public.is_active_member() then
        raise exception 'Only active members can refer friends.' using errcode = '42501', hint = '2ci';
    end if;
    select slug into found_slug from public.referral_links where member_profile_id = me;
    if found_slug is null then
        found_slug := public.referral_slug_for(me);
        insert into public.referral_links (member_profile_id, slug) values (me, found_slug)
        on conflict (member_profile_id) do nothing;
        select slug into found_slug from public.referral_links where member_profile_id = me;
    end if;
    return found_slug;
end;
$$;

-- The app records a share after the member sends (or opens the share sheet).
create or replace function public.record_referral_share(p_channel text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
begin
    if me is null or not public.is_active_member() then return; end if;
    if p_channel not in ('messages', 'email', 'share_sheet') then
        raise exception 'Unknown share channel.' using errcode = '22023';
    end if;
    -- Sample (App Review) shares aren't counted.
    if (select is_sample from public.member_profiles where id = me) then return; end if;
    insert into public.referral_events (member_profile_id, kind, channel) values (me, 'shared', p_channel);
end;
$$;

revoke execute on function public.referral_slug_for(uuid) from public, anon, authenticated;
revoke execute on function public.my_referral_slug() from public, anon;
revoke execute on function public.record_referral_share(text) from public, anon;
grant execute on function public.my_referral_slug() to authenticated;
grant execute on function public.record_referral_share(text) to authenticated;
