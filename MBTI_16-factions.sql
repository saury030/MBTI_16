-- Add faction data to the existing character profiles.
alter table public.character_profiles
  add column if not exists faction text not null default '',
  add column if not exists faction_description text not null default '';
