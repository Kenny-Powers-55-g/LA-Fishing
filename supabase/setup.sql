-- OceanCast accounts: run this once in your Supabase project (SQL Editor > New query > Run).
-- One row per person holds their saved spots, their own pins, catch log and settings.
-- Row Level Security means a signed-in person can only ever see or change their own row.

create table if not exists public.oc_user_data (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.oc_user_data enable row level security;

drop policy if exists "read own data"   on public.oc_user_data;
drop policy if exists "add own data"    on public.oc_user_data;
drop policy if exists "change own data" on public.oc_user_data;
drop policy if exists "delete own data" on public.oc_user_data;

create policy "read own data"   on public.oc_user_data for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own data"    on public.oc_user_data for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own data" on public.oc_user_data for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own data" on public.oc_user_data for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.oc_user_data from anon;
grant select, insert, update, delete on public.oc_user_data to authenticated;

-- "Delete my account" in the app: removes the person's sign-in and (by cascade) their data.
create or replace function public.oc_delete_me()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.oc_delete_me() from public, anon;
grant execute on function public.oc_delete_me() to authenticated;

-- =====================================================================================
-- Profiles (usernames) and friends. Safe to run again: it only adds what is missing.
-- =====================================================================================

-- One profile per person: a unique username and what they share with friends.
create table if not exists public.oc_profiles (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  username      text not null,
  share_spots   boolean not null default false,
  share_catches boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint oc_username_format check (username ~ '^[a-z0-9_]{3,20}$')
);
create unique index if not exists oc_profiles_username on public.oc_profiles (username);

alter table public.oc_profiles enable row level security;
drop policy if exists "signed-in people see usernames" on public.oc_profiles;   -- the old "anyone signed in sees every username"
drop policy if exists "see own and linked usernames"   on public.oc_profiles;
drop policy if exists "add own profile"                on public.oc_profiles;
drop policy if exists "change own profile"             on public.oc_profiles;
-- Who can read profiles is set below, after the friends table it depends on ("see own and linked usernames").
create policy "add own profile"    on public.oc_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own profile" on public.oc_profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.oc_profiles from anon;
grant select, insert, update on public.oc_profiles to authenticated;

-- A username + password sign-up passes the chosen username along; make its profile right away.
create or replace function public.oc_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u text := lower(new.raw_user_meta_data ->> 'username');
begin
  if u is not null and u ~ '^[a-z0-9_]{3,20}$' then
    insert into public.oc_profiles (user_id, username) values (new.id, u) on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists oc_new_user_profile on auth.users;
create trigger oc_new_user_profile after insert on auth.users
  for each row execute function public.oc_new_user_profile();

-- Daily lookup counts for oc_username_free() and oc_find_user(). A sender is counted by a one-way code of
-- their network address (or account) mixed with the daily secret in oc_report_salt; yesterday's rows are deleted.
create table if not exists public.oc_lookup_limits (
  day    date not null,
  bucket text not null,
  n      integer not null default 0,
  primary key (day, bucket)
);
alter table public.oc_lookup_limits enable row level security;
revoke all on public.oc_lookup_limits from public, anon, authenticated;

-- Counts one lookup against today's limit for `who` (an account id, or null for "this network address").
-- Gives today's count so far and whether the sender was known; only the functions below call it.
drop function if exists public.oc_count_lookup(text, uuid);
create or replace function public.oc_count_lookup(kind text, who uuid, out n integer, out known boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  hdr json := nullif(current_setting('request.headers', true), '')::json;
  ip  text;
  net text;
  s   text;
  b   text;
begin
  delete from public.oc_lookup_limits where day < current_date;
  known := true;
  if who is not null then
    b := kind || ':' || who::text;
  else
    -- Same address rules as oc_report_catch(): only Cloudflare's header, IPv6 counted by its /48 network (one home or office often has many /64s)
    insert into public.oc_report_salt (day, salt) values (current_date, gen_random_uuid()::text) on conflict (day) do nothing;
    select rs.salt into s from public.oc_report_salt rs where rs.day = current_date;
    ip := nullif(trim(coalesce(hdr ->> 'cf-connecting-ip', '')), '');
    begin
      net := case when ip is null then null when family(ip::inet) = 6 then network(set_masklen(ip::inet, 48))::text else host(ip::inet) end;
    exception when others then
      net := null;
    end;
    known := net is not null;
    b := kind || ':' || case when net is null then 'unknown' else encode(sha256(convert_to(s || '|' || kind || '|' || net, 'UTF8')), 'hex') end;
  end if;
  insert into public.oc_lookup_limits as l (day, bucket, n) values (current_date, b, 1)
    on conflict (day, bucket) do update set n = l.n + 1
    returning l.n into n;
end;
$$;
revoke all on function public.oc_count_lookup(text, uuid) from public, anon, authenticated;

-- "Is this username free?" for the sign-up form (works before signing in). Limited per network address,
-- so it can't be used to test name after name; the sign-up itself still refuses a taken name.
create or replace function public.oc_username_free(name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  per_sender  constant integer := 40;    -- checks a day from one network address
  per_unknown constant integer := 2000;  -- checks a day, all together, whose address isn't known
  c record;
begin
  select * into c from public.oc_count_lookup('free', null);
  if c.n > (case when c.known then per_sender else per_unknown end) then
    raise exception 'Too many username checks today. Try again tomorrow.';
  end if;
  return not exists (select 1 from public.oc_profiles p where p.username = lower(name));
end;
$$;
revoke all on function public.oc_username_free(text) from public;
grant execute on function public.oc_username_free(text) to anon, authenticated;

-- Find one person by their exact username (for "Add a friend"). Signed-in only, 30 lookups a day per
-- account. Answers nothing for a name that doesn't exist, so it can't be used to browse.
create or replace function public.oc_find_user(name text)
returns table (user_id uuid, username text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  per_day constant integer := 30;
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  if name is null or lower(name) !~ '^[a-z0-9_]{3,20}$' then return; end if;
  if (select c.n from public.oc_count_lookup('find', me) c) > per_day then
    raise exception 'Too many username searches today. Try again tomorrow.';
  end if;
  return query select p.user_id, p.username from public.oc_profiles p where p.username = lower(name);
end;
$$;
revoke all on function public.oc_find_user(text) from public, anon;
grant execute on function public.oc_find_user(text) to authenticated;

-- Friend requests. A request is 'pending' until the other person accepts it.
-- Either person can delete the row: that declines, cancels or unfriends.
create table if not exists public.oc_friends (
  requester  uuid not null references auth.users(id) on delete cascade,
  addressee  uuid not null references auth.users(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
-- Only one request per pair, whichever way round it was sent
create unique index if not exists oc_friends_pair
  on public.oc_friends (least(requester, addressee), greatest(requester, addressee));

-- How many friend requests the person asking has waiting (a policy can't count rows of its own table directly)
create or replace function public.oc_pending_sent()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.oc_friends where requester = (select auth.uid()) and status = 'pending';
$$;
revoke all on function public.oc_pending_sent() from public, anon;
grant execute on function public.oc_pending_sent() to authenticated;

alter table public.oc_friends enable row level security;
drop policy if exists "see own friendships"   on public.oc_friends;
drop policy if exists "send friend requests"  on public.oc_friends;
drop policy if exists "accept friend requests" on public.oc_friends;
drop policy if exists "end friendships"       on public.oc_friends;
create policy "see own friendships" on public.oc_friends for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
create policy "send friend requests" on public.oc_friends for insert to authenticated
  with check ((select auth.uid()) = requester and status = 'pending'
              and public.oc_pending_sent() < 20);   -- requests sent by id skip oc_find_user's daily limit
create policy "accept friend requests" on public.oc_friends for update to authenticated
  using ((select auth.uid()) = addressee) with check ((select auth.uid()) = addressee);
create policy "end friendships" on public.oc_friends for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));
revoke all on public.oc_friends from anon;
grant select, insert, update, delete on public.oc_friends to authenticated;
-- The only change allowed after sending is the status (accepting)
revoke update on public.oc_friends from authenticated;
grant update (status) on public.oc_friends to authenticated;

-- A person sees their own profile and those of people they have a friend request or friendship with
-- (either way round). Finding someone new goes through oc_find_user(): one exact username at a time,
-- a limited number of times a day, so nobody can list every username.
-- A profile holds nothing else private: no email, no spots, no catches.
create policy "see own and linked usernames" on public.oc_profiles for select to authenticated
  using ((select auth.uid()) = user_id or exists (
    select 1 from public.oc_friends f
     where (f.requester = (select auth.uid()) and f.addressee = oc_profiles.user_id)
        or (f.addressee = (select auth.uid()) and f.requester = oc_profiles.user_id)));

-- Text that should hold JSON, or null if it doesn't (saved data is stored as text).
create or replace function public.oc_try_jsonb(t text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  return t::jsonb;
exception when others then
  return null;
end;
$$;

-- A saved list, or an empty list if it's missing or not a list
create or replace function public.oc_json_list(t text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(public.oc_try_jsonb(t)) = 'array' then public.oc_try_jsonb(t) else '[]'::jsonb end;
$$;

-- Per-friend sharing: what one person (owner) shares with one friend (viewer).
-- No row means "use my default" (share_spots / share_catches on the owner's profile).
create table if not exists public.oc_shares (
  owner   uuid not null references auth.users(id) on delete cascade,
  viewer  uuid not null references auth.users(id) on delete cascade,
  spots   boolean not null default false,
  catches boolean not null default false,
  primary key (owner, viewer),
  check (owner <> viewer)
);
alter table public.oc_shares enable row level security;
drop policy if exists "manage own sharing" on public.oc_shares;
-- Only the owner sees or changes these rows; friends only get the result through oc_friend_data()
create policy "manage own sharing" on public.oc_shares for all to authenticated
  using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
revoke all on public.oc_shares from anon;
grant select, insert, update, delete on public.oc_shares to authenticated;

-- oc_friend_data(), what friends see, is near the end of this file, after the tables it reads.

-- =====================================================================================
-- Abuse limits. Safe to run again.
-- =====================================================================================

-- Each person's saved data (spots, catch log, settings) is capped at about 1 MB: room for roughly 650
-- logged trips with their readings, but too little to use the free database as file storage (photos
-- never leave the phone). NOT VALID: existing rows aren't rechecked until they next change.
alter table public.oc_user_data drop constraint if exists oc_user_data_size;
alter table public.oc_user_data add constraint oc_user_data_size check (octet_length(data::text) <= 1000000) not valid;

-- At most 20 unanswered friend requests out at once, so nobody can spam every username.
create or replace function public.oc_my_pending_requests()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.oc_friends where requester = (select auth.uid()) and status = 'pending';
$$;
revoke all on function public.oc_my_pending_requests() from public, anon;
grant execute on function public.oc_my_pending_requests() to authenticated;

drop policy if exists "send friend requests" on public.oc_friends;
create policy "send friend requests" on public.oc_friends for insert to authenticated
  with check ((select auth.uid()) = requester and status = 'pending' and public.oc_my_pending_requests() < 20);

-- =====================================================================================
-- Anonymous community catch reports. Safe to run again.
-- Anyone can send one (no account needed) to help tune the scores. A report holds only:
-- the fish, one of seven big areas, the day, the result, the model's score and the 0-1
-- grade of each reading. Never a spot, pin, coordinates, time of day, sizes, counts, bait,
-- notes, photos, username or account id, so a report can't lead anyone to a spot or a person.
-- Nobody can read the reports themselves: the only way out is oc_community_stats(), which
-- returns totals and averages, and nothing at all from fewer than 5 reports.
-- =====================================================================================

create table if not exists public.oc_community_reports (
  id          bigint generated always as identity primary key,
  reported_on date not null default current_date,      -- the day only, never the time
  sp          text not null check (sp ~ '^[a-z]{2,20}$'),
  region      text not null check (region in ('sw', 'acadiana', 'terr', 'nola', 'delta', 'north', 'offshore')),
  result      text not null check (result in ('caught', 'slow', 'none')),
  score       smallint check (score between 0 and 100),
  factors     jsonb not null check (jsonb_typeof(factors) = 'object' and octet_length(factors::text) <= 1000)
);
alter table public.oc_community_reports enable row level security;
-- No policies on purpose: nobody reads or writes this table directly, only through the two functions below.
revoke all on public.oc_community_reports from public, anon, authenticated;

-- Daily send limits. A report is counted against a one-way fingerprint of the sender's network
-- address mixed with a random secret that is thrown away the next day. The fingerprint is never
-- stored with the report, and yesterday's counts and secret are deleted, so the limits can't be
-- used to work out who sent what.
create table if not exists public.oc_report_salt (
  day  date primary key,
  salt text not null
);
create table if not exists public.oc_report_limits (
  day    date not null,
  bucket text not null,
  n      integer not null default 0,
  primary key (day, bucket)
);
alter table public.oc_report_salt enable row level security;
alter table public.oc_report_limits enable row level security;
revoke all on public.oc_report_salt from public, anon, authenticated;
revoke all on public.oc_report_limits from public, anon, authenticated;

-- Send one anonymous report. The app calls this without the person's sign-in, even when they're signed in.
-- Readings are rounded to one decimal so they can't be matched back to one spot's exact numbers.
create or replace function public.oc_report_catch(sp text, region text, result text, score integer, factors jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  per_sender constant integer := 12;     -- reports a day from one network address
  per_day    constant integer := 1500;   -- past this many a day from everyone, only a sender's first 2 still get in
  first_few  constant integer := 2;      -- ...so a flood from many addresses can't shut real anglers out
  ceiling    constant integer := 10000;  -- the hard backstop, whoever is sending
  per_unknown constant integer := 300;   -- reports a day, all together, whose sender address isn't known
  hdr  json := nullif(current_setting('request.headers', true), '')::json;
  ip   text;
  net  text;
  s    text;
  b    text;
  cnt  integer;
  f    jsonb := '{}'::jsonb;
  k    text;
  v    jsonb;
begin
  if sp is null or sp !~ '^[a-z]{2,20}$' then raise exception 'Unknown fish'; end if;
  if region is null or region not in ('sw', 'acadiana', 'terr', 'nola', 'delta', 'north', 'offshore') then raise exception 'Unknown area'; end if;
  if result is null or result not in ('caught', 'slow', 'none') then raise exception 'Unknown result'; end if;
  if score is not null and (score < 0 or score > 100) then raise exception 'Score out of range'; end if;
  if factors is null or jsonb_typeof(factors) <> 'object' then raise exception 'No readings'; end if;
  for k, v in select e.key, e.value from jsonb_each(factors) as e loop
    if k !~ '^[a-z]{2,10}$' or jsonb_typeof(v) <> 'number' or v::text::numeric < 0 or v::text::numeric > 1 then
      raise exception 'Bad reading';
    end if;
    f := f || jsonb_build_object(k, round(v::text::numeric, 1));
  end loop;
  if (select count(*) from jsonb_object_keys(f)) not between 1 and 30 then raise exception 'Bad readings'; end if;

  -- Forget yesterday's limits and secret, then count this report against today's
  delete from public.oc_report_limits where day < current_date;
  delete from public.oc_report_salt where day < current_date;
  insert into public.oc_report_salt (day, salt) values (current_date, gen_random_uuid()::text) on conflict (day) do nothing;
  select rs.salt into s from public.oc_report_salt rs where rs.day = current_date;
  -- Only Cloudflare's own header: it is set at Supabase's edge and replaces anything the sender puts there.
  -- x-forwarded-for is not used, because a sender can write whatever they like into it.
  ip := nullif(trim(coalesce(hdr ->> 'cf-connecting-ip', '')), '');
  -- A phone on IPv6 can use a fresh address for every request, but they all share their network's
  -- first 48 bits, so an IPv6 sender is counted by that /48 network. IPv4 is counted by address.
  begin
    net := case when ip is null then null when family(ip::inet) = 6 then network(set_masklen(ip::inet, 48))::text else host(ip::inet) end;
  exception when others then
    net := null;                          -- not an address at all: count it with the unknowns
  end;
  b := case when net is null then 'unknown' else encode(sha256(convert_to(s || '|' || net, 'UTF8')), 'hex') end;
  insert into public.oc_report_limits as l (day, bucket, n) values (current_date, b, 1)
    on conflict (day, bucket) do update set n = l.n + 1
    returning l.n into cnt;
  if cnt > (case when b = 'unknown' then per_unknown else per_sender end) then
    raise exception 'Daily limit reached. Thanks for all the reports; try again tomorrow.';
  end if;
  if (select sum(l.n) from public.oc_report_limits l where l.day = current_date) > (case when cnt <= first_few then ceiling else per_day end) then
    raise exception 'Daily limit reached for everyone. Try again tomorrow.';
  end if;

  insert into public.oc_community_reports (sp, region, result, score, factors)
  values (sp, region, result, score, f);
end;
$$;
revoke all on function public.oc_report_catch(text, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.oc_report_catch(text, text, text, integer, jsonb) to anon, authenticated;

-- Totals and averages for the hourly job that tunes the scores (and for anyone curious).
-- Per fish, for all areas together ("all") and for each area: how many trips caught fish or not,
-- the average grade of each reading on good and slow trips, and how often each score band caught fish.
-- A group with fewer than 5 reports is left out entirely; an average from fewer than 3 is left blank.
create or replace function public.oc_community_stats_now()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- At most 15 reports per fish, area and day count, picked in an order nobody can steer (not first come),
  -- so a flood of made-up reports on one day can't drag the tuning around
  with r0 as (
    select c.*, row_number() over (partition by c.reported_on, c.sp, c.region order by md5(c.id::text)) as k
    from public.oc_community_reports c
    where c.reported_on > current_date - 730
  ),
  r as (
    select r0.sp, r0.region, r0.result = 'caught' as good, r0.score, r0.factors from r0 where r0.k <= 15
  ),
  cells as (
    select r.sp, coalesce(r.region, 'all') as region,
           count(*) filter (where r.good) as caught, count(*) filter (where not r.good) as slow,
           count(*) filter (where r.score >= 75) as ex_n, count(*) filter (where r.score >= 75 and r.good) as ex_c,
           count(*) filter (where r.score >= 55 and r.score < 75) as gd_n, count(*) filter (where r.score >= 55 and r.score < 75 and r.good) as gd_c,
           count(*) filter (where r.score >= 35 and r.score < 55) as fr_n, count(*) filter (where r.score >= 35 and r.score < 55 and r.good) as fr_c,
           count(*) filter (where r.score < 35) as po_n, count(*) filter (where r.score < 35 and r.good) as po_c
    from r
    group by grouping sets ((r.sp, r.region), (r.sp))
    having count(*) >= 5
  ),
  facs as (
    select r.sp, coalesce(r.region, 'all') as region, e.key,
           avg(e.value::numeric) filter (where r.good) as gm, count(*) filter (where r.good) as gn,
           avg(e.value::numeric) filter (where not r.good) as sm, count(*) filter (where not r.good) as sn
    from r cross join lateral jsonb_each_text(r.factors) as e(key, value)
    group by grouping sets ((r.sp, r.region, e.key), (r.sp, e.key))
  ),
  band(k, n, c) as (
    select 'ex', count(*) filter (where score >= 75), count(*) filter (where score >= 75 and good) from r
    union all select 'gd', count(*) filter (where score >= 55 and score < 75), count(*) filter (where score >= 55 and score < 75 and good) from r
    union all select 'fr', count(*) filter (where score >= 35 and score < 55), count(*) filter (where score >= 35 and score < 55 and good) from r
    union all select 'po', count(*) filter (where score < 35), count(*) filter (where score < 35 and good) from r
  ),
  cellj as (
    select c.sp, c.region, jsonb_build_object(
      'caught', c.caught, 'slow', c.slow,
      'b', jsonb_strip_nulls(jsonb_build_object(
        'ex', case when c.ex_n >= 5 then jsonb_build_array(c.ex_n, c.ex_c) end,
        'gd', case when c.gd_n >= 5 then jsonb_build_array(c.gd_n, c.gd_c) end,
        'fr', case when c.fr_n >= 5 then jsonb_build_array(c.fr_n, c.fr_c) end,
        'po', case when c.po_n >= 5 then jsonb_build_array(c.po_n, c.po_c) end)),
      'f', coalesce((
        select jsonb_object_agg(x.key, jsonb_build_array(
          case when x.gn >= 3 then round(x.gm, 3) end, x.gn,
          case when x.sn >= 3 then round(x.sm, 3) end, x.sn))
        from facs x where x.sp = c.sp and x.region = c.region), '{}'::jsonb)) as j
    from cells c
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'regions', coalesce((select jsonb_object_agg(q.region, q.n) from (
        select r.region, count(*) as n from r group by r.region having count(*) >= 5) q), '{}'::jsonb),
    'bands', coalesce((select jsonb_object_agg(band.k, jsonb_build_array(band.n, band.c)) from band where band.n >= 5), '{}'::jsonb),
    'species', coalesce((select jsonb_object_agg(q.sp, q.regions) from (
        select cellj.sp, jsonb_object_agg(cellj.region, cellj.j) as regions from cellj group by cellj.sp) q), '{}'::jsonb));
$$;
-- Internal: only oc_community_stats() below calls it, at most once an hour.
revoke all on function public.oc_community_stats_now() from public, anon, authenticated;

-- The public totals are worked out at most once an hour and kept here, so nobody can make the database
-- redo the sums over every report on each request.
create table if not exists public.oc_community_snapshot (
  id   integer primary key check (id = 1),
  made timestamptz not null,
  data jsonb not null
);
alter table public.oc_community_snapshot enable row level security;
revoke all on public.oc_community_snapshot from public, anon, authenticated;

create or replace function public.oc_community_stats()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  snap record;
  fresh jsonb;
begin
  select cs.made, cs.data into snap from public.oc_community_snapshot cs where cs.id = 1;
  if found and snap.made > now() - interval '1 hour' then
    return snap.data;
  end if;
  -- One caller does the sums; anyone arriving at the same moment waits and then gets its result
  perform pg_advisory_xact_lock(hashtext('oc_community_stats'));
  select cs.made, cs.data into snap from public.oc_community_snapshot cs where cs.id = 1;
  if found and snap.made > now() - interval '1 hour' then
    return snap.data;
  end if;
  fresh := public.oc_community_stats_now() || jsonb_build_object('as_of', now());
  insert into public.oc_community_snapshot (id, made, data) values (1, now(), fresh)
    on conflict (id) do update set made = excluded.made, data = excluded.data;
  return fresh;
end;
$$;
revoke all on function public.oc_community_stats() from public, anon, authenticated;
grant execute on function public.oc_community_stats() to anon, authenticated;

-- =====================================================================================
-- Phone notifications (web push). Safe to run again.
-- A phone or computer that turns on notifications under My alerts gets one row here: the address its
-- browser's push service gave it (Apple, Google, Mozilla or Microsoft), the two keys that encrypt messages
-- to it, and a copy of its alert rules plus the few settings that change their answers (starred spots,
-- boat size, depth, tuning). No account, username, email or network address is stored, and the row isn't
-- linked to an account. The hourly job reads the rows with the project's secret key, checks each device's
-- rules with the page's own scoring and sends anything new. Nobody else can read the table: the app can
-- only add, change or remove its own device's row, through the functions below, with a random key that
-- only that device holds. Turning notifications off deletes the row.
-- =====================================================================================

create table if not exists public.oc_push_devices (
  device_id  uuid primary key,
  key_hash   text not null,                        -- sha-256 of the device's random key (the key stays on the device)
  endpoint   text not null unique,                 -- the push service address for this browser
  p256dh     text not null,
  auth       text not null,
  watch      jsonb not null default '{}'::jsonb check (jsonb_typeof(watch) = 'object' and octet_length(watch::text) <= 8000),
  sent       jsonb not null default '{}'::jsonb,   -- what was already sent, so nothing repeats (the job keeps 8 days)
  fails      integer not null default 0,           -- refused sends in a row; the job drops the row after 10
  created_on date not null default current_date,
  last_ok    date,                                 -- the day a notification last reached it
  updated_at timestamptz not null default now()    -- the last time the device itself checked in
);
alter table public.oc_push_devices enable row level security;
-- No policies on purpose: the app goes through oc_push_save() / oc_push_delete(), the hourly job uses the secret key.
revoke all on public.oc_push_devices from public, anon, authenticated;
grant select, update, delete on public.oc_push_devices to service_role;

-- New devices a day, counted like community reports: by a one-way code of the network address mixed with
-- the daily secret in oc_report_salt, deleted the next day.
create table if not exists public.oc_push_limits (
  day    date not null,
  bucket text not null,
  n      integer not null default 0,
  primary key (day, bucket)
);
alter table public.oc_push_limits enable row level security;
revoke all on public.oc_push_limits from public, anon, authenticated;

-- Add or update this device. The app calls it without the person's sign-in.
-- p_key is the device's own random key: the first call sets it, later calls must send the same one.
create or replace function public.oc_push_save(p_device uuid, p_key text, p_endpoint text, p_p256dh text, p_auth text, p_watch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  per_sender  constant integer := 10;      -- new devices a day from one network address
  per_unknown constant integer := 300;     -- new devices a day, all together, whose sender address isn't known
  per_day     constant integer := 3000;    -- new devices a day from everyone together (the backstop)
  max_devices constant integer := 25000;   -- raise this if the database has room (each row is about 2 KB)
  hdr  json := nullif(current_setting('request.headers', true), '')::json;
  h    text;
  old  text;
  ip   text;
  net  text;
  s    text;
  b    text;
  cnt  integer;
begin
  if p_device is null then raise exception 'No device id'; end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Bad device key'; end if;
  -- Only the push services browsers use, so the hourly job can never be pointed at any other address
  if p_endpoint is null or length(p_endpoint) > 1024
     or p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[!-~]+$' then
    raise exception 'Not a push service address';
  end if;
  if p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' then raise exception 'Bad push key'; end if;
  if p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Bad push secret'; end if;
  if p_watch is null or jsonb_typeof(p_watch) <> 'object' or octet_length(p_watch::text) > 8000 then raise exception 'Bad alert list'; end if;
  if jsonb_typeof(coalesce(p_watch -> 'rules', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_watch -> 'rules', '[]'::jsonb)) > 20 then
    raise exception 'Too many alerts';
  end if;
  h := encode(sha256(convert_to(p_key, 'UTF8')), 'hex');

  select d.key_hash into old from public.oc_push_devices d where d.device_id = p_device;
  if found then
    if old <> h then raise exception 'Not this device'; end if;
    -- The same browser address can't be listed under two devices
    delete from public.oc_push_devices d where d.endpoint = p_endpoint and d.device_id <> p_device;
    update public.oc_push_devices d
       set endpoint = p_endpoint, p256dh = p_p256dh, auth = p_auth, watch = p_watch, updated_at = now(),
           fails = case when d.endpoint = p_endpoint then d.fails else 0 end
     where d.device_id = p_device;
    return;
  end if;

  -- A browser that cleared its storage comes back with a new device id but the same address: replace its old row
  delete from public.oc_push_devices d where d.endpoint = p_endpoint;
  if not found then
    if (select count(*) from public.oc_push_devices) >= max_devices then
      raise exception 'Notifications are full right now. Alerts still show in the app.';
    end if;
    delete from public.oc_push_limits where day < current_date;
    delete from public.oc_report_salt where day < current_date;
    insert into public.oc_report_salt (day, salt) values (current_date, gen_random_uuid()::text) on conflict (day) do nothing;
    select rs.salt into s from public.oc_report_salt rs where rs.day = current_date;
    -- Same address rules as oc_report_catch(): only Cloudflare's header, IPv6 counted by its /48 network (one home or office often has many /64s)
    ip := nullif(trim(coalesce(hdr ->> 'cf-connecting-ip', '')), '');
    begin
      net := case when ip is null then null when family(ip::inet) = 6 then network(set_masklen(ip::inet, 48))::text else host(ip::inet) end;
    exception when others then
      net := null;
    end;
    b := case when net is null then 'unknown' else encode(sha256(convert_to(s || '|push|' || net, 'UTF8')), 'hex') end;
    insert into public.oc_push_limits as l (day, bucket, n) values (current_date, b, 1)
      on conflict (day, bucket) do update set n = l.n + 1
      returning l.n into cnt;
    if cnt > (case when b = 'unknown' then per_unknown else per_sender end)
       or (select sum(l.n) from public.oc_push_limits l where l.day = current_date) > per_day then
      raise exception 'Too many new devices today. Try again tomorrow.';
    end if;
  end if;

  insert into public.oc_push_devices (device_id, key_hash, endpoint, p256dh, auth, watch)
  values (p_device, h, p_endpoint, p_p256dh, p_auth, p_watch);
end;
$$;
revoke all on function public.oc_push_save(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.oc_push_save(uuid, text, text, text, text, jsonb) to anon, authenticated;

-- Turn notifications off for this device (needs the device's own key). Does nothing if it's already gone.
create or replace function public.oc_push_delete(p_device uuid, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.oc_push_devices d
   where d.device_id = p_device and d.key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
$$;
revoke all on function public.oc_push_delete(uuid, text) from public, anon, authenticated;
grant execute on function public.oc_push_delete(uuid, text) to anon, authenticated;

-- For the hourly job only (secret key): record what was sent and remove devices the push services dropped.
-- p_sent: [{device_id, sent, fails, ok}]; p_gone: [{device_id, endpoint}] (the endpoint must still match, so a
-- device that re-subscribed in the meantime isn't removed). Also forgets devices that neither opened the app
-- nor received a notification for 180 days.
create or replace function public.oc_push_mark(p_sent jsonb, p_gone jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.oc_push_devices d
     set sent = u.sent, fails = greatest(0, coalesce(u.fails, 0)), last_ok = case when u.ok then current_date else d.last_ok end
    from jsonb_to_recordset(coalesce(p_sent, '[]'::jsonb)) as u(device_id uuid, sent jsonb, fails integer, ok boolean)
   where d.device_id = u.device_id and jsonb_typeof(u.sent) = 'object';
  delete from public.oc_push_devices d
   using jsonb_to_recordset(coalesce(p_gone, '[]'::jsonb)) as g(device_id uuid, endpoint text)
   where d.device_id = g.device_id and d.endpoint = g.endpoint;
  delete from public.oc_push_devices d
   where d.updated_at < now() - interval '180 days' and coalesce(d.last_ok, d.created_on) < current_date - 180;
  -- Every working device gets the welcome notification within a day or so; one that has never had a push go
  -- through after two weeks is a dead sign-up, and only takes room under the device cap
  delete from public.oc_push_devices d
   where d.last_ok is null and d.created_on < current_date - 14;
end;
$$;
revoke all on function public.oc_push_mark(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.oc_push_mark(jsonb, jsonb) to service_role;

-- =====================================================================================
-- Anonymous visit counts. Safe to run again.
-- The site counts page views, visits, and how many devices come by each day, week and month, plus which fish,
-- spots and parts of the app were looked at and where visitors came from (Google, Facebook, direct...). Only
-- plain daily totals are stored: no cookies, no network address, no account, no id. A device remembers in
-- its own storage the last day/week/month it was counted, so it's counted once in each. Browsers set to
-- "do not track" (or Global Privacy Control) aren't counted at all. Only accounts listed in oc_admins can
-- read the totals, through oc_site_stats().
-- =====================================================================================

create table if not exists public.oc_stats (
  day  date not null,                                   -- Louisiana date
  kind text not null check (kind in ('view', 'visitor', 'event', 'ref')),
  name text not null check (name ~ '^[a-z0-9:_./-]{1,60}$'),
  n    integer not null default 0,
  primary key (day, kind, name)
);
alter table public.oc_stats enable row level security;
revoke all on public.oc_stats from public, anon, authenticated;

-- Who can see the totals: add your own account once (README, "Visit counts").
create table if not exists public.oc_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.oc_admins enable row level security;
revoke all on public.oc_admins from public, anon, authenticated;

-- Count a small batch from one page: {"v": [views], "u": [visitor kinds], "e": [events], "r": "referrer"}.
-- The app calls it without the person's sign-in. Limited per network address, so nobody can inflate the counts
-- much, and capped in how many different names a day can hold, so it can't fill the database.
create or replace function public.oc_count(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  per_sender  constant integer := 600;     -- batches a day from one network address
  per_unknown constant integer := 30000;   -- batches a day, all together, whose address isn't known
  max_names   constant integer := 3000;    -- different names a day (beyond this, only known names still count)
  max_items   constant integer := 25;      -- items in one batch
  today date := (now() at time zone 'America/Chicago')::date;
  c record;
  item record;
  n_items integer := 0;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 4000 then raise exception 'Bad count'; end if;
  select * into c from public.oc_count_lookup('count', null);
  if c.n > (case when c.known then per_sender else per_unknown end) then
    return;                                        -- over today's limit: quietly not counted
  end if;
  for item in
    select 'view' as kind, v.value #>> '{}' as name from jsonb_array_elements(case when jsonb_typeof(p -> 'v') = 'array' then p -> 'v' else '[]' end) v
    union all
    select 'visitor', v.value #>> '{}' from jsonb_array_elements(case when jsonb_typeof(p -> 'u') = 'array' then p -> 'u' else '[]' end) v
    union all
    select 'event', v.value #>> '{}' from jsonb_array_elements(case when jsonb_typeof(p -> 'e') = 'array' then p -> 'e' else '[]' end) v
    union all
    select 'ref', p ->> 'r' where jsonb_typeof(p -> 'r') = 'string'
  loop
    n_items := n_items + 1;
    exit when n_items > max_items;
    continue when item.name is null or item.name !~ '^[a-z0-9:_./-]{1,60}$';
    continue when item.kind = 'visitor' and item.name not in ('day', 'week', 'month', 'visit');
    if exists (select 1 from public.oc_stats s where s.day = today and s.kind = item.kind and s.name = item.name)
       or (select count(*) from public.oc_stats s where s.day = today) < max_names then
      insert into public.oc_stats as s (day, kind, name, n) values (today, item.kind, item.name, 1)
        on conflict (day, kind, name) do update set n = s.n + 1;
    end if;
  end loop;
end;
$$;
revoke all on function public.oc_count(jsonb) from public, anon, authenticated;
grant execute on function public.oc_count(jsonb) to anon, authenticated;

-- Is the signed-in person the site owner? (Shows the "Site stats" button.)
create or replace function public.oc_am_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.oc_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.oc_am_admin() from public, anon;
grant execute on function public.oc_am_admin() to authenticated;

-- The totals for the owner: every row of the last `days` days (at most a year), newest first.
-- Visitors this week / month are the sums of the "week" / "month" rows since the week / month began,
-- because each device is counted once in each.
create or replace function public.oc_site_stats(days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/Chicago')::date;
  since date;
begin
  if not exists (select 1 from public.oc_admins a where a.user_id = (select auth.uid())) then
    raise exception 'Only the site owner can see the visit counts';
  end if;
  since := today - greatest(1, least(coalesce(days, 30), 366)) + 1;
  return jsonb_build_object(
    'today', today,
    'rows', coalesce((select jsonb_agg(jsonb_build_array(s.day, s.kind, s.name, s.n) order by s.day desc, s.n desc)
                      from public.oc_stats s where s.day >= least(since, date_trunc('month', today - 31)::date)), '[]'::jsonb));
end;
$$;
revoke all on function public.oc_site_stats(integer) from public, anon;
grant execute on function public.oc_site_stats(integer) to authenticated;

-- =====================================================================================
-- Trips with friends. Safe to run again.
-- Someone shares a plan (a spot, a day and a few hours); their accepted friends see it and can say they're
-- going. Only the owner's friends ever see a trip, and only people who can see it can join it.
-- =====================================================================================

-- True when a and b are accepted friends. Used by the policies below (it reads oc_friends with extra
-- rights so a policy doesn't depend on who can see which friendship rows).
create or replace function public.oc_are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Answers only about the person asking, so it can't be used to map who is friends with whom
  select (select auth.uid()) in (a, b) and exists (select 1 from public.oc_friends f
                  where f.status = 'accepted'
                    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
revoke all on function public.oc_are_friends(uuid, uuid) from public, anon;
grant execute on function public.oc_are_friends(uuid, uuid) to authenticated;

create table if not exists public.oc_trips (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  spot_id    text not null check (spot_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  spot_name  text not null check (char_length(spot_name) between 1 and 60),
  sp         text check (sp ~ '^[a-z]{2,20}$'),
  day        date not null,
  from_h     smallint check (from_h between 0 and 23),
  to_h       smallint check (to_h between 1 and 24),
  score      smallint check (score between 0 and 100),
  note       text check (char_length(note) <= 140),
  created_at timestamptz not null default now(),
  check (from_h is null or to_h is null or to_h > from_h)
);
create index if not exists oc_trips_owner_day on public.oc_trips (owner, day);
-- How many trips someone has from yesterday on (a policy can't count rows of its own table directly)
create or replace function public.oc_upcoming_trips(who uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.oc_trips where owner = who and who = (select auth.uid()) and day >= current_date - 1;
$$;
revoke all on function public.oc_upcoming_trips(uuid) from public, anon;
grant execute on function public.oc_upcoming_trips(uuid) to authenticated;
alter table public.oc_trips enable row level security;
drop policy if exists "see own and friends' trips" on public.oc_trips;
drop policy if exists "plan own trips"             on public.oc_trips;
drop policy if exists "cancel own trips"           on public.oc_trips;
create policy "see own and friends' trips" on public.oc_trips for select to authenticated
  using ((select auth.uid()) = owner or public.oc_are_friends((select auth.uid()), owner));
-- From yesterday to two weeks ahead, and at most 10 upcoming trips per person
create policy "plan own trips" on public.oc_trips for insert to authenticated
  with check ((select auth.uid()) = owner
              and day between current_date - 1 and current_date + 14
              and public.oc_upcoming_trips((select auth.uid())) < 10);
create policy "cancel own trips" on public.oc_trips for delete to authenticated
  using ((select auth.uid()) = owner);
revoke all on public.oc_trips from anon;
grant select, insert, delete on public.oc_trips to authenticated;

-- Who's going. You can add or remove only yourself, and only on a trip you can see.
create table if not exists public.oc_trip_going (
  trip_id    uuid not null references public.oc_trips(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index if not exists oc_trip_going_user on public.oc_trip_going (user_id);
alter table public.oc_trip_going enable row level security;
drop policy if exists "see who's going" on public.oc_trip_going;
drop policy if exists "join a trip"     on public.oc_trip_going;
drop policy if exists "leave a trip"    on public.oc_trip_going;
-- On a trip you can see, you see yourself and your own friends going (not strangers who are friends of the owner)
create policy "see who's going" on public.oc_trip_going for select to authenticated
  using (exists (select 1 from public.oc_trips t where t.id = trip_id)
         and ((select auth.uid()) = user_id or public.oc_are_friends((select auth.uid()), user_id)));
create policy "join a trip" on public.oc_trip_going for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.oc_trips t where t.id = trip_id and t.day >= current_date - 1));
create policy "leave a trip" on public.oc_trip_going for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.oc_trip_going from anon;
grant select, insert, delete on public.oc_trip_going to authenticated;

-- =====================================================================================
-- Sharing single spots and catches. Safe to run again.
-- Besides "all my spots" / "all my catches" for a friend (oc_shares), a person can pick one spot or one
-- catch and share just that with the friends they choose. A row names the item by its id in the owner's
-- saved data; the item itself stays in oc_user_data, so deleting it there stops the share too.
-- =====================================================================================
create table if not exists public.oc_item_shares (
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  viewer     uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('spot', 'catch')),
  item       text not null check (item ~ '^[A-Za-z0-9_.-]{1,40}$'),
  created_at timestamptz not null default now(),
  primary key (owner, viewer, kind, item),
  check (owner <> viewer)
);
create index if not exists oc_item_shares_viewer on public.oc_item_shares (viewer, owner);
-- How many single shares someone has made (a policy can't count rows of its own table directly)
create or replace function public.oc_item_share_count(who uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.oc_item_shares where owner = who and who = (select auth.uid());
$$;
revoke all on function public.oc_item_share_count(uuid) from public, anon;
grant execute on function public.oc_item_share_count(uuid) to authenticated;
alter table public.oc_item_shares enable row level security;
drop policy if exists "see own single shares"   on public.oc_item_shares;
drop policy if exists "share with a friend"     on public.oc_item_shares;
drop policy if exists "stop sharing"            on public.oc_item_shares;
-- Only the owner sees these rows; friends only get the shared items through oc_friend_data()
create policy "see own single shares" on public.oc_item_shares for select to authenticated
  using ((select auth.uid()) = owner);
-- Only with an accepted friend, and at most 3000 single shares per person
create policy "share with a friend" on public.oc_item_shares for insert to authenticated
  with check ((select auth.uid()) = owner
              and public.oc_are_friends((select auth.uid()), viewer)
              and public.oc_item_share_count((select auth.uid())) < 3000);
create policy "stop sharing" on public.oc_item_shares for delete to authenticated
  using ((select auth.uid()) = owner);
revoke all on public.oc_item_shares from anon;
grant select, insert, delete on public.oc_item_shares to authenticated;

-- What your accepted friends chose to share with you: their pinned spots and/or their catch log, and
-- `items`: the single spots and catches they picked for you, newest first ({kind, at, item}).
-- Runs with extra rights so it can read their saved data, but only ever returns what they shared,
-- only for accepted friends, and only a fixed set of spot and catch fields (never notes).
-- Adding `items` changed what it returns, and Postgres can't change that in place
drop function if exists public.oc_friend_data();
create function public.oc_friend_data()
returns table (user_id uuid, username text, spots jsonb, catches jsonb, items jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.username,
         case when coalesce(s.spots, p.share_spots) then public.oc_json_list(d.data ->> 'la-fish-myspots') end,
         case when coalesce(s.catches, p.share_catches) then (
           -- Only these fields are ever shared. Notes, amounts, size, weight, kept/released counts, bait,
           -- photos and saved readings stay private, including any field added to the log later.
           select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'id', c -> 'id', 'sp', c -> 'sp', 'spot', c -> 'spot', 'date', c -> 'date',
             'depth', c -> 'depth', 'result', c -> 'result', 'scoreAtLog', c -> 'scoreAtLog'))), '[]'::jsonb)
           from jsonb_array_elements(public.oc_json_list(d.data ->> 'la-fish-catches-v1')) as c
           where jsonb_typeof(c) = 'object'
         ) end,
         (select coalesce(jsonb_agg(x.v order by x.at desc), '[]'::jsonb) from (
            select i.created_at as at, jsonb_build_object('kind', 'spot', 'at', i.created_at, 'item', jsonb_strip_nulls(jsonb_build_object(
                     'id', m -> 'id', 'name', m -> 'name', 'lat', m -> 'lat', 'lon', m -> 'lon', 'depth_ft', m -> 'depth_ft'))) as v
              from public.oc_item_shares i
              cross join jsonb_array_elements(public.oc_json_list(d.data ->> 'la-fish-myspots')) as m
             where i.owner = p.user_id and i.viewer = (select auth.uid()) and i.kind = 'spot'
               and jsonb_typeof(m) = 'object' and m ->> 'id' = i.item
            union all
            -- The same few catch fields as above, never notes, sizes, counts, bait or photos
            select i.created_at, jsonb_build_object('kind', 'catch', 'at', i.created_at, 'item', jsonb_strip_nulls(jsonb_build_object(
                     'id', c -> 'id', 'sp', c -> 'sp', 'spot', c -> 'spot', 'date', c -> 'date',
                     'depth', c -> 'depth', 'result', c -> 'result', 'scoreAtLog', c -> 'scoreAtLog')))
              from public.oc_item_shares i
              cross join jsonb_array_elements(public.oc_json_list(d.data ->> 'la-fish-catches-v1')) as c
             where i.owner = p.user_id and i.viewer = (select auth.uid()) and i.kind = 'catch'
               and jsonb_typeof(c) = 'object' and c ->> 'id' = i.item
            order by 1 desc limit 300) as x)
  from public.oc_friends f
  join public.oc_profiles p
    on p.user_id = case when f.requester = (select auth.uid()) then f.addressee else f.requester end
  left join public.oc_user_data d on d.user_id = p.user_id
  left join public.oc_shares s on s.owner = p.user_id and s.viewer = (select auth.uid())
  where f.status = 'accepted' and (select auth.uid()) in (f.requester, f.addressee);
$$;
revoke all on function public.oc_friend_data() from public, anon;
grant execute on function public.oc_friend_data() to authenticated;

-- Tell the API about new tables and functions right away (it can otherwise take a few minutes to notice)
notify pgrst, 'reload schema';
