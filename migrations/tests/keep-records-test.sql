-- Run after multiclub-access-test.sql (uses its helpers) and schema-keep-records.sql.
\set ON_ERROR_STOP on
begin;
do $$
declare nep uuid := (select id from clubs where slug='nepcali'); u uuid := gen_random_uuid(); s uuid := gen_random_uuid();
  cup uuid; pl uuid; pay uuid; m uuid; total numeric; q text;
begin
  insert into auth.users(id,email,email_confirmed_at) values (u,'keep-coach@x.com',now()),(s,'keep-stranger@x.com',now());
  insert into club_members(club_id,user_id,role) values (nep,u,'coach');

  insert into players(club_id,name) values (nep,'Leaving Player') returning id into pl;
  insert into payments(club_id,player_id,amount,paid) values (nep,pl,50,true) returning id into pay;
  select sum(amount) into total from payments;
  perform t_run('authenticated',u::text,nep,format('delete from players where id=%L',pl));
  perform t_check('coach deleted the player', (select count(*)::text from players where id=pl), '0');
  perform t_check('payment kept under their name', (select player_name||' '||coalesce(player_id::text,'none') from payments where id=pay), 'Leaving Player none');
  perform t_check('club total unchanged', (select (sum(amount)=total)::text from payments), 'true');

  insert into tournaments(club_id,name,num_teams) values (nep,'Keep Cup',3) returning id into cup;
  q := format('select generate_fixtures(%L,''[["A","C"],["A","B"],["B","C"]]'',%%s,3,''{"A":"Ram"}'')',cup);
  perform t_check('coach builds fixtures', t_run('authenticated',u::text,nep,format(q,0)), '');
  perform t_check('three fixtures in order', (select string_agg(match_no||home_team||away_team||stage,' ' order by match_no) from matches where tournament_id=cup), '1ACleague 2ABleague 3BCleague');
  perform t_check('team names saved', (select team_names->>'A' from tournaments where id=cup), 'Ram');
  perform t_check('no results: rebuilt freely', t_run('authenticated',u::text,nep,format(q,0)), '');
  perform t_check('visitor cannot rebuild', t_run('anon',null,nep,format(q,9)), 'ERR%');
  perform t_check('stranger cannot rebuild', t_run('authenticated',s::text,nep,format(q,9)), 'ERR%');

  perform t_check('21 teams refused', t_run('authenticated',u::text,nep,format('select generate_fixtures(%L,''[["A","B"]]'',0,21)',cup)), 'ERR%up to 20 teams%');
  perform t_check('no fixtures refused', t_run('authenticated',u::text,nep,format('select generate_fixtures(%L,''[]'',0,4)',cup)), 'ERR%no fixtures%');

  select id into m from matches where tournament_id=cup and match_no=1;
  update matches set home_goals=2, away_goals=1 where id=m;
  perform t_check('result not agreed: refused', t_run('authenticated',u::text,nep,format(q,0)), 'ERR%1 match with a result%');
  perform t_check('direct delete refused', t_run('authenticated',u::text,nep,format('delete from matches where tournament_id=%L',cup)), 'ERR%has a result%');
  perform t_check('second fixture list refused', t_run('authenticated',u::text,nep,format('insert into matches(tournament_id,match_no) values (%L,1)',cup)), 'ERR%');
  perform t_check('score still there', (select home_goals||'-'||away_goals||' of '||(select count(*) from matches where tournament_id=cup) from matches where id=m), '2-1 of 3');
  perform t_run('authenticated',u::text,nep,format(q,1));
  perform t_check('agreed: rebuilt without results', (select count(*)||' '||count(home_goals) from matches where tournament_id=cup), '3 0');

  select id into m from matches where tournament_id=cup and match_no=1;
  insert into goals(club_id,match_id,team,scorer) values (nep,m,'A','Ram');
  perform t_check('a scorer alone counts as a result', t_run('authenticated',u::text,nep,format(q,0)), 'ERR%');
  delete from tournaments where id=cup;
  perform t_check('deleting a whole cup still works', (select count(*)::text from matches where tournament_id=cup), '0');
end $$;
rollback;
