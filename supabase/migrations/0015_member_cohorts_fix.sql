-- 0015: fixes the portal and app loading after 0014.
--
-- With member_cohorts keyed on (member, cohort), the API read it as a second
-- path from member_profiles to cohorts, so "the member's cohort" became
-- ambiguous and profile lists stopped loading. A plain id key ends that;
-- the unique pair still stops duplicates.

alter table public.member_cohorts drop constraint member_cohorts_pkey;
alter table public.member_cohorts add column id bigint generated always as identity primary key;
alter table public.member_cohorts add constraint member_cohorts_member_cohort_key unique (member_profile_id, cohort_id);

notify pgrst, 'reload schema';
