-- Who can see single shared spots and catches. Run by tests/check_sql.sh on a throwaway local Postgres,
-- never on the live project. Each check raises an error if it fails.
insert into auth.users (id) values
 ('a0000000-0000-4000-8000-000000000000'), ('b0000000-0000-4000-8000-000000000000'),
 ('c0000000-0000-4000-8000-000000000000'), ('e0000000-0000-4000-8000-000000000000');
insert into public.oc_profiles (user_id, username) values
 ('a0000000-0000-4000-8000-000000000000', 'amy'), ('b0000000-0000-4000-8000-000000000000', 'bob'),
 ('c0000000-0000-4000-8000-000000000000', 'cal'), ('e0000000-0000-4000-8000-000000000000', 'eve')
 on conflict (user_id) do update set username = excluded.username;
insert into public.oc_friends (requester, addressee, status) values
 ('a0000000-0000-4000-8000-000000000000', 'b0000000-0000-4000-8000-000000000000', 'accepted'),
 ('c0000000-0000-4000-8000-000000000000', 'a0000000-0000-4000-8000-000000000000', 'accepted');
insert into public.oc_user_data (user_id, data) values ('a0000000-0000-4000-8000-000000000000', jsonb_build_object(
 'la-fish-myspots', '[{"id":"u1","name":"Secret hole","lat":29.2,"lon":-90.6,"depth_ft":6,"extra":"x"},{"id":"u2","name":"Other","lat":29.3,"lon":-90.7}]',
 'la-fish-catches-v1', '[{"id":"c1","sp":"redfish","spot":"u1","date":"2026-12-10","result":"caught","notes":"PRIVATE","bait":"PRIVATE","lenIn":27},{"id":"c2","sp":"trout","spot":"u2","date":"2026-12-11","result":"slow"}]'));

create function pg_temp.as_user(id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', id, false); $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
  begin if cond is not true then raise exception 'FAILED: %', what; end if; end $$;

set role authenticated;
-- Amy shares one spot and one catch with Bob
select pg_temp.as_user('a0000000-0000-4000-8000-000000000000');
insert into public.oc_item_shares (viewer, kind, item) values ('b0000000-0000-4000-8000-000000000000', 'spot', 'u1');
select pg_sleep(0.01);
insert into public.oc_item_shares (viewer, kind, item) values ('b0000000-0000-4000-8000-000000000000', 'catch', 'c1');
-- ...but not with Eve, who isn't her friend
do $$ begin
  insert into public.oc_item_shares (viewer, kind, item) values ('e0000000-0000-4000-8000-000000000000', 'spot', 'u1');
  raise exception 'FAILED: shared with a stranger';
exception when insufficient_privilege then null; end $$;
select pg_temp.ok((select count(*) from public.oc_item_shares) = 2, 'Amy sees her own shares');

-- Bob sees exactly those two, with only the allowed fields
select pg_temp.as_user('b0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select count(*) from public.oc_item_shares) = 0, 'Bob cannot read the share rows');
do $$ begin
  insert into public.oc_item_shares (owner, viewer, kind, item) values ('a0000000-0000-4000-8000-000000000000', 'b0000000-0000-4000-8000-000000000000', 'spot', 'u2');
  raise exception 'FAILED: Bob shared Amy''s spot';
exception when insufficient_privilege then null; end $$;
select pg_temp.ok((select spots is null and catches is null and jsonb_array_length(items) = 2 from public.oc_friend_data() where username = 'amy'), 'Bob gets 2 items, no whole lists');
select pg_temp.ok((select items::text not like '%PRIVATE%' and items::text not like '%lenIn%' and items::text not like '%extra%' from public.oc_friend_data() where username = 'amy'), 'no private fields');
select pg_temp.ok((select items -> 0 -> 'item' ->> 'id' = 'c1' and items -> 1 -> 'item' ->> 'name' = 'Secret hole' from public.oc_friend_data() where username = 'amy'), 'newest first, item contents');

-- Cal is Amy's friend too, but she picked nothing for him
select pg_temp.as_user('c0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select items = '[]'::jsonb from public.oc_friend_data() where username = 'amy'), 'Cal sees no items');
-- Eve sees nothing of Amy at all
select pg_temp.as_user('e0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select count(*) from public.oc_friend_data()) = 0, 'Eve sees nobody');

-- Amy deletes the catch from her log: the share stops showing it
reset role;
update public.oc_user_data set data = jsonb_set(data, '{la-fish-catches-v1}', to_jsonb('[{"id":"c2","sp":"trout","spot":"u2","date":"2026-12-11","result":"slow"}]'::text))
 where user_id = 'a0000000-0000-4000-8000-000000000000';
set role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select jsonb_array_length(items) = 1 from public.oc_friend_data() where username = 'amy'), 'deleted catch no longer shared');

-- Amy stops sharing the spot
select pg_temp.as_user('a0000000-0000-4000-8000-000000000000');
delete from public.oc_item_shares where kind = 'spot';
select pg_temp.as_user('b0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select items = '[]'::jsonb from public.oc_friend_data() where username = 'amy'), 'unshared spot gone');

-- Whole-log sharing still works alongside
select pg_temp.as_user('a0000000-0000-4000-8000-000000000000');
update public.oc_profiles set share_catches = true where user_id = 'a0000000-0000-4000-8000-000000000000';
select pg_temp.as_user('b0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select jsonb_array_length(catches) = 1 from public.oc_friend_data() where username = 'amy'), 'whole log shared');

-- Unfriended: nothing at all
reset role;
delete from public.oc_friends where requester = 'a0000000-0000-4000-8000-000000000000';
set role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-000000000000');
select pg_temp.ok((select count(*) from public.oc_friend_data()) = 0, 'unfriended sees nothing');
reset role;
select 'shares.sql: all checks passed';
