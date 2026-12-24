-- Run after multiclub-access-test.sql (uses its helpers), ../schema-keep-records.sql and ../schema-knockouts.sql.
\set ON_ERROR_STOP on
begin;
do $$
declare g int; n int; nep uuid := (select id from clubs where slug='nepcali'); oth uuid; cup uuid; cup3 uuid; q text; ko text;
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

  -- Groups: the earlier letter wins every match, so group 1 of 4 is A, E, I, M, Q in that order.
  foreach g in array array[4, 2] loop
    n := g * 5;
    insert into tournaments(club_id,name,num_teams,format) values (nep,'KO groups '||g,n, jsonb_build_object('type','groups','third',true,
      'groups',(select jsonb_object_agg(chr(64+i), (i-1)%g+1) from generate_series(1,n) i),
      'bracket',case g when 4 then '["1.1","2.2","1.3","2.4","1.2","2.1","1.4","2.3"]' else '["1.1","2.2","1.2","2.1"]' end::jsonb)) returning id into cup;
    insert into matches(club_id,tournament_id,match_no,stage,home_team,away_team,home_goals,away_goals)
      select nep, cup, row_number() over (order by a, b), 'league', chr(64+a), chr(64+b), 1, 0
      from generate_series(1,n) a, generate_series(1,n) b where a < b and a % g = b % g;
    q := format('select seed_knockouts(%L)', cup);
    ko := 'select string_agg(stage||home_team||away_team, '' '' order by match_no) from matches where stage<>''league'' and tournament_id=' || quote_literal(cup);
    perform t_check(g||' groups: group matches', (select count(*)::text from matches where tournament_id=cup), (g*10)::text);
    perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
    if g = 4 then
      perform t_check('4 groups: quarter-finals', t_run('anon',null,nep,ko), 'quarterAF quarterCH quarterBE quarterDG');
      update matches set home_goals=1, away_goals=0 where tournament_id=cup and stage='quarter' and home_team<>'D';
      update matches set home_goals=2, away_goals=2 where tournament_id=cup and stage='quarter' and home_team='D';
      perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
      perform t_check('level quarter-final: only the other semi-final', (select string_agg(slot||home_team||away_team,' ') from matches where tournament_id=cup and stage='semi'), '1AC');
      update matches set pens_home=3, pens_away=4 where tournament_id=cup and stage='quarter' and home_team='D';
      perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
      perform t_check('semi-finals after penalties', (select string_agg(home_team||away_team,' ' order by match_no) from matches where tournament_id=cup and stage='semi'), 'AC BG');
    else
      perform t_check('2 groups: semi-finals', t_run('anon',null,nep,ko), 'semiAD semiBC');
    end if;
    update matches set home_goals=0, away_goals=1 where tournament_id=cup and stage='semi';
    perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
    perform t_check(g||' groups: 3rd place and final', (select string_agg(stage||home_team||away_team,' ' order by match_no) from matches where tournament_id=cup and stage in ('third','final')),
      case g when 4 then 'thirdAB finalCG' else 'thirdAB finalDC' end);
    perform t_check(g||' groups: nothing twice', t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q), 'false');
  end loop;
  -- Straight knockout, 5 teams: 3 skip the first round.
  insert into tournaments(club_id,name,num_teams) values (nep,'KO straight',3) returning id into cup;
  perform t_check('straight knockout is set up', t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,
    format('select generate_fixtures(%L,''[]'',0,5,null,null,''{"type":"knockout","third":true,"bracket":["C",null,"D","E","A",null,"B",null]}'')',cup)), '');
  ko := 'select string_agg(stage||slot||home_team||away_team, '' '' order by match_no) from matches where tournament_id=' || quote_literal(cup);
  perform t_check('first round and the match nobody waits for', t_run('anon',null,nep,ko), 'quarter2DE semi2AB');
  q := format('select seed_knockouts(%L)', cup);
  update matches set home_goals=0, away_goals=1 where tournament_id=cup;
  perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
  perform t_check('winner moves on', t_run('anon',null,nep,ko), 'quarter2DE semi2AB semi1CE');
  update matches set home_goals=2, away_goals=0 where tournament_id=cup and slot=1;
  perform t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,q);
  perform t_check('then 3rd place and final', t_run('anon',null,nep,ko), 'quarter2DE semi2AB semi1CE third1EA final1CB');

  -- The table decides: no knockouts at all.
  insert into tournaments(club_id,name,num_teams,format) values (nep,'KO none',3,'{"type":"league","bracket":[],"third":null}') returning id into cup3;
  insert into matches(club_id,tournament_id,match_no,stage,home_team,away_team,home_goals,away_goals) values (nep,cup3,1,'league','A','B',0,1);
  perform t_check('table decides: no final', t_run('authenticated',(select owner_id::text from clubs where id=nep),nep,format('select seed_knockouts(%L)',cup3)), 'false');
  perform t_check('visitor cannot set a knockout match', t_run('anon',null,nep,format('select put_knockout(%L,''final'',1,''A'',''B'')',cup)), 'ERR%permission denied%');
end $$;
rollback;
