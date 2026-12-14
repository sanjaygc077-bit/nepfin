-- synthetic data with the same shape/counts as live
insert into auth.users (id,email) values ('00000000-0000-0000-0000-00000000000a','sanjay.gc09@gmail.com');
insert into players (id,name) select gen_random_uuid(),'P'||g from generate_series(1,42) g;
insert into payments (player_id,amount,paid) select id,50,true from players limit 26;
insert into payments (player_id,amount,paid) select null,-60,true from generate_series(1,6);
insert into tournaments (id) values ('11111111-0000-0000-0000-000000000001'),('11111111-0000-0000-0000-000000000002'),('11111111-0000-0000-0000-000000000003');
insert into matches (tournament_id) values (null);
insert into matches (tournament_id) select '11111111-0000-0000-0000-000000000002' from generate_series(1,6);
insert into matches (tournament_id) select '11111111-0000-0000-0000-000000000003' from generate_series(1,3);
insert into tournament_history (name) values ('a'),('b'),('c');
insert into club_settings (id,data) values (1,'{"news":["hi"]}') on conflict (id) do nothing;
insert into polls (id,question) values ('22222222-0000-0000-0000-000000000001','Q');
insert into poll_responses (poll_id,name) select '22222222-0000-0000-0000-000000000001','N'||g from generate_series(1,4) g;
insert into results (data) select '{}' from generate_series(1,5);
insert into snaps (url,path) select 'u', g||'.jpg' from generate_series(1,17) g;
insert into visitors (ip_hash) select md5(g::text) from generate_series(1,249) g;
insert into storage.buckets values ('snaps','snaps',true) on conflict do nothing;
insert into storage.objects (bucket_id,name) select 'snaps', g||'.jpg' from generate_series(1,17) g;
insert into storage.objects (bucket_id,name) select 'snaps', 'players/'||g||'.jpg' from generate_series(1,9) g;
