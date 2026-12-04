-- 0017: RSVPs couldn't be saved.
--
-- The app confirms every save by asking for the saved row's created_at.
-- event_rsvps (0011) only had updated_at, so tapping Going or Can't make it
-- failed with "column event_rsvps.created_at does not exist". Adding the
-- column fixes every build already on phones, with no app update needed.

alter table public.event_rsvps
    add column if not exists created_at timestamptz not null default now();

notify pgrst, 'reload schema';
