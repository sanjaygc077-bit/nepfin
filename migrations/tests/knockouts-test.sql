-- Run after multiclub-access-test.sql (uses its helpers), ../schema-keep-records.sql and ../schema-knockouts.sql.
\set ON_ERROR_STOP on
begin;
do $$
declare nep uuid := (select id from clubs where slug='nepcali'); oth uuid; cup uuid; cup3 uuid; q text; ko text;
begin
  update clubs set open_scores = true where id = nep;
  insert into clubs(slug,name) values ('ko-other','Other') returning id into oth;
  insert into tournaments(club_id,name,num_teams,created_at) values (nep,'KO Cup',4,'2099-06-01') returning id into cup;
  -- A beats all, B and C level on points and goal difference (C scored more), D loses all.
  insert into matches(club_id,tournament_id,match_no,stage,home_team,away_team,home_goals,away_goals) values
    (nep,cup,1,'league','A','D',2,0),(nep,cup,2,'league','B','C',1,1),(nep,cup,3,'league','A','C',1,0),
    (nep,cup,4,'league','D','B',0,1),(nep,cup,5,'league','A','B',1,0),(nep,cup,6,'league','C','D',null,1);
  q := format('select seed_knockouts(%L)', cup);
  ko := 'select string_agg(stage||match_no||home_team||away_team, '' '' order by match_no) from matches where stage<>''league'' and tournament_id=' || quote_literal(cup);
  perform t_check('league not finished: nothing', t_run('anon',null,nep,q), 'false');
  update matches set home_goals=2 where tournament_id=cup and match_no=6;
  perform t_check('visitor sets up the final', t_run('anon',null,nep,q), 'true');
  perform t_check('seeded from the table', t_run('anon',null,nep,ko), 'third7BD final8AC');
  perform t_check('second time changes nothing', t_run('anon',null,nep,q), 'false');
  update matches set home_goals = case match_no when 4 then 9 else 0 end where tournament_id=cup and match_no in (4,6);
  perform t_run('anon',null,nep,q);
  perform t_check('unplayed knockouts follow the table', t_run('anon',null,nep,ko), 'third7CB final8AD');
  update matches set home_goals=1 where tournament_id=cup and stage='final';
  update matches set home_goals = case match_no when 4 then 0 else 2 end where tournament_id=cup and match_no in (4,6);
  perform t_run('anon',null,nep,q);
  perform t_check('a started final keeps its teams', t_run('anon',null,nep,ko), 'third7BD final8AD');
  perform t_check('not from another club', t_run('anon',null,oth,q), 'ERR%');
  update clubs set open_scores = true where id = oth;
  perform t_check('not from another open club', t_run('anon',null,oth,q), 'ERR%not in this club%');
  update clubs set open_scores = false where id = nep;
  perform t_check('visitor refused when scores are closed', t_run('anon',null,nep,q), 'ERR%');
  perform t_check('owner allowed', t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q), 'false');

  insert into tournaments(club_id,name,num_teams) values (nep,'KO 3',3) returning id into cup3;
  insert into matches(club_id,tournament_id,match_no,stage,home_team,away_team,home_goals,away_goals) values
    (nep,cup3,1,'league','A','B',0,1),(nep,cup3,2,'league','A','C',0,1),(nep,cup3,3,'league','B','C',0,1);
  perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,format('select seed_knockouts(%L)',cup3));
  perform t_check('three teams: only a final', (select string_agg(stage||home_team||away_team,' ') from matches where tournament_id=cup3 and stage<>'league'), 'finalCB');
end $$;
rollback;
