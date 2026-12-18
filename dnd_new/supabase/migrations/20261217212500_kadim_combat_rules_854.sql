-- Build 85.4. Game metadata and private helpers only. No campaign rewrite.
create schema kadim_rules_854;
revoke all on schema kadim_rules_854 from public,anon,authenticated;

create function kadim_rules_854.sid(x jsonb)
returns text language sql stable set search_path='' as $$
 select coalesce(
  (select ar.data->>'id' from public.adventure_rules_v74 ar
   where ar.id='spell:'||replace(coalesce(x->>'sourceId',nullif(x->>'id',''),x#>>'{}'),'v47-','')),
  (select ar.data->>'id' from public.adventure_rules_v74 ar where ar.id like 'spell:%' and lower(ar.data->>'name')=lower(trim(coalesce(x->>'name',x->>1,x#>>'{}'))) limit 1),
  (select ar.data->>'id' from public.adventure_rules_v74 ar where ar.id like 'spell:%' and ar.data->>'legacy'=coalesce(x->>'id',x#>>'{}') limit 1))
$$;

create function kadim_rules_854.blocked(s jsonb,d jsonb,c jsonb,walking boolean default false)
returns boolean language sql stable set search_path='' as $$
 with f as (select z from jsonb_array_elements(s->'encounter') z where z->>'characterId'=c->>'id' and coalesce((s->>'encounterActive')::boolean,false)),
 conditions as (
  select e from jsonb_array_elements(case when jsonb_typeof(c->'effects')='array' then c->'effects' else '[]' end) e
  union all select e from f cross join lateral jsonb_array_elements(case when jsonb_typeof(z->'effects')='array' then z->'effects' else '[]' end) e
  union all select e from jsonb_array_elements(d->'effects') e
   where (e->'targets') ? ('c:'||(c->>'id')) or exists(select from f where (e->'targets') ? ('e:'||(z->>'id')))
 )
 select c is null or public.v74_incapacitated(c) or exists(select from f where public.v74_incapacitated(z))
 or exists(select from conditions where lower(trim(coalesce(e->>'name',e#>>'{}')))=any(
   array['incapacitated','unconscious','paralyzed','petrified','stunned','sersemlemiş','bilinçsiz','felçli','taşlaşmış'] ||
   case when walking then array['grappled','restrained','yakalanmış','kısıtlanmış'] else array[]::text[] end))
$$;

create function kadim_rules_854.spend(s jsonb,d jsonb,c jsonb,k text,spell_level int default null)
returns jsonb language plpgsql set search_path='' as $$
declare cid text:=c->>'id'; t jsonb:=coalesce(d#>array['turns',cid],'{}'); n int;
begin
 if coalesce((t->>'override')::boolean,false) then return jsonb_set(d,array['turns',cid],t-'override');end if;
 if not coalesce((s->>'encounterActive')::boolean,false) then return d;end if;
 if not coalesce((s#>>'{battleMap,published}')::boolean,false) or not exists(
  select from jsonb_array_elements(s->'encounter') f where f->>'characterId'=cid and (k='reaction' or (f->>'turn')::boolean)
 ) then raise exception 'Sıranı ve savaşın açık olduğunu kontrol et';end if;
 if k not in ('action','bonus','reaction','surge') or k is null then raise exception 'Aksiyon türü eksik';end if;
 if spell_level is not null then
  if (k='bonus' and t ? 'otherSpell') or (t ? 'bonusSpell' and (k<>'action' or spell_level>0)) then
   raise exception 'Bonus aksiyon büyüsüyle aynı turda yalnızca bir aksiyonluk cantrip kullanılabilir';
  end if;
  if k='bonus' then t:=t||'{"bonusSpell":true}'::jsonb;
  elsif k<>'action' or spell_level>0 then t:=t||'{"otherSpell":true}'::jsonb;end if;
 end if;
 n:=coalesce((t->>k)::int,0)+1;
 if n>(case when k='action' and t ? 'surge' then 2 else 1 end) then
  raise exception 'Bu tur için % hakkın kalmadı',case k when 'bonus' then 'bonus aksiyon' when 'reaction' then 'tepki' when 'surge' then 'Action Surge' else 'aksiyon' end;
 end if;
 return d||jsonb_build_object('turns',coalesce(d->'turns','{}')||jsonb_build_object(cid,t||jsonb_build_object(k,n)));
end $$;

-- Reactions replenish on the owner's turn. Spell-combination restrictions last for one turn only.
create function kadim_rules_854.turn_reset(d jsonb,st jsonb,prev jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare t jsonb; was text; actor text; cid text;
begin
 if (st->>'encounterActive') is distinct from (prev->>'encounterActive') or (st#>>'{battleMap,combatId}') is distinct from (prev#>>'{battleMap,combatId}') then return d-'turns';end if;
 if not d ? 'turns' then return d;end if;
 select f->>'id',f->>'characterId' into actor,cid from jsonb_array_elements(st->'encounter') f where (f->>'turn')::boolean limit 1;
 select f->>'id' into was from jsonb_array_elements(prev->'encounter') f where (f->>'turn')::boolean limit 1;
 if actor is not distinct from was and st->>'encounterRound' is not distinct from prev->>'encounterRound' then return d;end if;
 select coalesce(jsonb_object_agg(key,value-'bonusSpell'-'otherSpell'-'override'),'{}') into t from jsonb_each(d->'turns') where key is distinct from cid;
 return jsonb_set(d,'{turns}',t);
end $$;

create function kadim_rules_854.rest(d jsonb,cid text,kind text)
returns jsonb language plpgsql set search_path='' as $$
declare ticks int:=case when kind='long' then 4800 else 600 end; remaining jsonb; checks jsonb;
begin
 select coalesce(jsonb_agg(case when x->>'sourceId'=cid and x->>'remaining' is not null then x||jsonb_build_object('remaining',(x->>'remaining')::int-ticks) else x end),'[]')
 into remaining from jsonb_array_elements(d->'effects') x where cid is null or x->>'sourceId' is distinct from cid or
 (not(kind='long' and coalesce((x->>'concentration')::boolean,false)) and (x->>'remaining' is null or (x->>'remaining')::int>ticks));
 select coalesce(jsonb_agg(case when z->>'status'='pending' and z->>'effectId' is not null and not exists(select from jsonb_array_elements(remaining) e where e->>'id'=z->>'effectId') then z||'{"status":"cancelled"}'::jsonb else z end),'[]') into checks from jsonb_array_elements(d->'rolls') z;
 return d||jsonb_build_object('effects',remaining,'rolls',checks);
end $$;

create function kadim_rules_854.choices(c jsonb, spells jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare prev text[]; next_ids text[]; old0 text[]; new0 text[]; cl text:=c->>'className'; res jsonb:=coalesce(c->'resources','{}'); lv int:=(c->>'level')::int; lvl boolean; free boolean;
begin
 if jsonb_typeof(spells) is distinct from 'array' then raise exception 'Büyü seçimi geçersiz';end if;
 select array_agg(distinct id order by id),array_agg(distinct id order by id) filter(where data->>'level'='0') into prev,old0
 from public.adventure_rules_v74 where id in(select 'spell:'||kadim_rules_854.sid(x) from jsonb_array_elements(c->'preparedSpells') x);
 select array_agg(distinct id order by id),array_agg(distinct id order by id) filter(where data->>'level'='0') into next_ids,new0
 from public.adventure_rules_v74 where id in(select 'spell:'||kadim_rules_854.sid(x) from jsonb_array_elements(spells) x);
 if prev is distinct from next_ids then
  if cl='Wizard' then raise exception 'Wizard için büyü kitabını kullan';end if;
  lvl:=coalesce((res->>'v854_level')::int,lv)<lv;
  free:=(prev is null and not res ? 'v854_set') or res ? 'v854_edit';
  if not free and not lvl and old0 is distinct from new0 then raise exception 'Cantrip değişimi için DM düzenleme izni gerekli';end if;
  if not free and cl in ('Bard','Ranger','Sorcerer','Warlock','Fighter','Rogue') then
    if not lvl then raise exception 'Bilinen büyüler yalnız seviye atlandığında değişir. Düzeltme için DM izin verebilir.';end if;
    if (select count(*) from unnest(prev) i where not i=any(coalesce(next_ids,'{}')))>1 then raise exception 'Bir seviyede yalnızca bir bilinen büyü değiştirilebilir';end if;
  elsif not free and not lvl and not res ? 'v854_prepare' and cl in ('Cleric','Paladin','Druid','Artificer') then
   raise exception 'Hazırlık için DM uzun dinlenmeyi tamamlamalı';end if;
  res:=(res-'v854_edit'-'v854_prepare')||'{"v854_set":1}'::jsonb;
 end if;
 if exists(select from jsonb_array_elements(c->'preparedSpells') x where kadim_rules_854.sid(x) is null and not spells @> jsonb_build_array(x)) then
  raise exception 'Tanınmayan eski büyü korunuyor. Liste kaydedilmedi.';end if;
 if prev is null or prev is distinct from next_ids then res:=res||jsonb_build_object('v854_level',lv);end if;
 return c||jsonb_build_object('resources',res,'preparedSpells',spells);
end $$;

create function kadim_rules_854.level_up()
returns trigger language plpgsql set search_path='' as $$
declare q record; oldc jsonb;
begin
 if jsonb_typeof(new.state->'characters') is distinct from 'array' or jsonb_typeof(old.state->'characters') is distinct from 'array' then return new;end if;
 for q in select value ch,ordinality n from jsonb_array_elements(new.state->'characters') with ordinality loop
  if q.ch->>'className'='Wizard' or q.ch#>>'{resources,v854_level}' is not null then continue;end if;
  select x into oldc from jsonb_array_elements(old.state->'characters') x where x->>'id'=q.ch->>'id' limit 1;
  if (q.ch->>'level')~'^[0-9]{1,2}$' and (oldc->>'level')~'^[0-9]{1,2}$' then
   if (q.ch->>'level')::int>(oldc->>'level')::int then
    new.state:=jsonb_set(new.state,array['characters',(q.n-1)::text,'resources'],coalesce(q.ch->'resources','{}')||jsonb_build_object('v854_level',(oldc->>'level')::int));
   end if;
  end if;
 end loop;
 return new;
end $$;
create trigger rules_854_level before update of state on public.campaigns for each row
 when (new.state->'characters' is distinct from old.state->'characters') execute function kadim_rules_854.level_up();

create function kadim_rules_854.cell(b jsonb,cx int,cy int,sz int,flag text)
returns boolean language sql immutable set search_path='' as $$
 select exists(select from jsonb_array_elements(b->'props') p where (p->>flag)::boolean
 and cx<(p->>'x')::int+greatest(1,(p->>'w')::int) and cx+sz>(p->>'x')::int
 and cy<(p->>'y')::int+greatest(1,(p->>'h')::int) and cy+sz>(p->>'y')::int)
$$;
create function kadim_rules_854.walk(b jsonb,ox int,oy int,tx int,ty int,sz int)
returns int language plpgsql immutable set search_path='' as $$
declare n int:=greatest(abs(ox-tx),abs(oy-ty)); cost int:=0; px int:=ox; py int:=oy; cx int;cy int;
begin
 if n>50 then raise exception 'Geçersiz başlangıç karesi';end if;
 for i in 1..n loop
  cx:=floor(ox+(tx-ox)*i::numeric/n+0.5);cy:=floor(oy+(ty-oy)*i::numeric/n+0.5);
  if kadim_rules_854.cell(b,cx,cy,sz,'blocksMove') or
   (px<>cx and py<>cy and kadim_rules_854.cell(b,px,cy,sz,'blocksMove') and kadim_rules_854.cell(b,cx,py,sz,'blocksMove')) then
    raise exception 'Yolda geçilemez engel var. Köşeyi dönmek için ara kareye ilerle.';end if;
  cost:=cost+case when kadim_rules_854.cell(b,cx,cy,sz,'difficult') then 10 else 5 end;
  px:=cx;py:=cy;
 end loop;
 return cost;
end $$;
create function kadim_rules_854.point(st jsonb,ref text)
returns jsonb language sql immutable set search_path='' as $$
 select t from jsonb_array_elements(st#>'{battleMap,tokens}') t join jsonb_array_elements(st->'encounter') f
 on t->>'combatantId'=f->>'id' where ref='e:'||(f->>'id') or ref='c:'||(f->>'characterId') limit 1
$$;
create function kadim_rules_854.distance(a jsonb,b jsonb)
returns int language sql immutable strict set search_path='' as $$
 select 5*greatest(0,(a->>'x')::int-(b->>'x')::int+1-coalesce((b->>'size')::int,1),
 (b->>'x')::int-(a->>'x')::int+1-coalesce((a->>'size')::int,1),
 (a->>'y')::int-(b->>'y')::int+1-coalesce((b->>'size')::int,1),
 (b->>'y')::int-(a->>'y')::int+1-coalesce((a->>'size')::int,1))
$$;
create function kadim_rules_854.cast_check(st jsonb,c jsonb,r jsonb,p jsonb,allow_manual boolean)
returns jsonb language plpgsql set search_path='' as $$
declare src jsonb; target jsonb; centre jsonb; ref text; ft int:=(r->>'ft')::int;
 radius int:=(r#>>'{area,size}')::int; required_gp int; idx int; qty int; inv jsonb:=c->'inventory';
begin
 if allow_manual and coalesce((p->>'manual')::boolean,false) then return c;end if;
 if coalesce((st->>'encounterActive')::boolean,false) then
  src:=kadim_rules_854.point(st,'c:'||(c->>'id'));
  if r->>'id' in ('fireball','shatter','burning-hands','fire-bolt','cure-wounds','healing-word','guiding-bolt','magic-missile','sacred-flame','revivify','eldritch-blast','ray-of-frost')
   and jsonb_array_length(coalesce(p->'targets','[]'))=0 then raise exception 'Büyü için hedef seç veya DM’den tek kullanımlık istisna iste';end if;
  if r->>'id' in ('fire-bolt','cure-wounds','healing-word','guiding-bolt','sacred-flame','revivify','ray-of-frost') and jsonb_array_length(p->'targets')>1 then raise exception 'Tek hedef seç';end if;
  if r#>>'{area,type}'='sphere' and ft is not null then
   if p ? 'centerX' and p ? 'centerY' then
    centre:=jsonb_build_object('x',(p->>'centerX')::int,'y',(p->>'centerY')::int);
    if (centre->>'x')::int not between 0 and (st#>>'{battleMap,cols}')::int-1 or (centre->>'y')::int not between 0 and (st#>>'{battleMap,rows}')::int-1 then raise exception 'Alan merkezi haritanın dışında';end if;
   else centre:=kadim_rules_854.point(st,p#>>'{targets,0}');end if;
   if kadim_rules_854.distance(src,centre)>ft then raise exception 'Alan merkezi menzil dışında';end if;
  end if;
  for ref in select jsonb_array_elements_text(p->'targets') loop
   target:=kadim_rules_854.point(st,ref);
   if src is not null and target is null and (ft is not null or radius is not null) then raise exception 'Hedef savaş haritasında yok';end if;
   if centre is not null and kadim_rules_854.distance(centre,target)>radius then raise exception 'Seçilen hedef alan dışında';end if;
   if centre is null and kadim_rules_854.distance(src,target)>coalesce(ft,radius) then raise exception 'Seçilen hedef menzil dışında';end if;
  end loop;
 end if;
 required_gp:=case r->>'id' when 'revivify' then 300 when 'raise-dead' then 500 when 'resurrection' then 1000 end;
 if required_gp is not null then
  select ordinality-1,coalesce((x->>'qty')::int,1) into idx,qty from jsonb_array_elements(inv) with ordinality a(x,ordinality)
   where x->>'id'=p->>'materialId' and not coalesce((x->>'equipped')::boolean,false)
   and coalesce(x->>'sourceItemId',x->>'id')='ex-v66-diamond-'||required_gp limit 1;
  if idx is null or qty<1 then raise exception 'Gerekli % GP elması seçilmeli. Özel malzeme için DM kontrolü iste.',required_gp;end if;
  inv:=case when qty=1 then inv-idx else jsonb_set(inv,array[idx::text,'qty'],to_jsonb(qty-1)) end;
  c:=jsonb_set(c,'{inventory}',inv);
 end if;
 return c;
end $$;
revoke all on all functions in schema kadim_rules_854 from public,anon,authenticated;


insert into public.adventure_rules_v74(id,data)
 select key,value from jsonb_each($meta${"spell:armor-of-agathys":{"id":"armor-of-agathys","name":"Armor of Agathys","nameTr":"Agathys Zırhı","level":1,"castingTime":"1 action","concentration":false,"rounds":600},"spell:arms-of-hadar":{"id":"arms-of-hadar","name":"Arms of Hadar","nameTr":"Hadar’ın Kolları","level":1,"castingTime":"1 action","concentration":false,"rounds":null},"spell:aura-of-life":{"id":"aura-of-life","name":"Aura of Life","nameTr":"Yaşam Aurası","level":4,"castingTime":"1 action","concentration":true,"rounds":100},"spell:aura-of-purity":{"id":"aura-of-purity","name":"Aura of Purity","nameTr":"Arınma Aurası","level":4,"castingTime":"1 action","concentration":true,"rounds":100},"spell:aura-of-vitality":{"id":"aura-of-vitality","name":"Aura of Vitality","nameTr":"Canlılık Aurası","level":3,"castingTime":"1 action","concentration":true,"rounds":10},"spell:banishing-smite":{"id":"banishing-smite","name":"Banishing Smite","nameTr":"Sürgün Darbesi","level":5,"castingTime":"1 bonus action","concentration":true,"rounds":10},"spell:circle-of-power":{"id":"circle-of-power","name":"Circle of Power","nameTr":"Kudret Çemberi","level":5,"castingTime":"1 action","concentration":true,"rounds":100},"spell:compelled-duel":{"id":"compelled-duel","name":"Compelled Duel","nameTr":"Zorunlu Düello","level":1,"castingTime":"1 bonus action","concentration":true,"rounds":10},"spell:conjure-barrage":{"id":"conjure-barrage","name":"Conjure Barrage","nameTr":"Mermi Yağmuru","level":3,"castingTime":"1 action","concentration":false,"rounds":null},"spell:crown-of-madness":{"id":"crown-of-madness","name":"Crown of Madness","nameTr":"Delilik Tacı","level":2,"castingTime":"1 action","concentration":true,"rounds":10},"spell:crusader-s-mantle":{"id":"crusader-s-mantle","name":"Crusader’s Mantle","nameTr":"Haçlı Sancağı","level":3,"castingTime":"1 action","concentration":true,"rounds":10},"spell:destructive-wave":{"id":"destructive-wave","name":"Destructive Wave","nameTr":"Yıkıcı Dalga","level":5,"castingTime":"1 action","concentration":false,"rounds":null},"spell:dissonant-whispers":{"id":"dissonant-whispers","name":"Dissonant Whispers","nameTr":"Uyumsuz Fısıltılar","level":1,"castingTime":"1 action","concentration":false,"rounds":null},"spell:elemental-bane":{"id":"elemental-bane","name":"Elemental Bane","nameTr":"Element Laneti","level":4,"castingTime":"1 action","concentration":true,"rounds":10},"spell:elemental-weapon":{"id":"elemental-weapon","name":"Elemental Weapon","nameTr":"Element Silahı","level":3,"castingTime":"1 action","concentration":true,"rounds":600},"spell:ensnaring-strike":{"id":"ensnaring-strike","name":"Ensnaring Strike","nameTr":"Sarmaşık Darbesi","level":1,"castingTime":"1 bonus action","concentration":true,"rounds":10},"spell:flame-arrows":{"id":"flame-arrows","name":"Flame Arrows","nameTr":"Alev Okları","level":3,"castingTime":"1 action","concentration":true,"rounds":600},"spell:grasping-vine":{"id":"grasping-vine","name":"Grasping Vine","nameTr":"Yakalayan Sarmaşık","level":4,"castingTime":"1 bonus action","concentration":true,"rounds":10},"spell:hunger-of-hadar":{"id":"hunger-of-hadar","name":"Hunger of Hadar","nameTr":"Hadar’ın Açlığı","level":3,"castingTime":"1 action","concentration":true,"rounds":10},"spell:mind-sliver":{"id":"mind-sliver","name":"Mind Sliver","nameTr":"Zihin Kıymığı","level":0,"castingTime":"1 action","concentration":false,"rounds":1},"spell:ray-of-sickness":{"id":"ray-of-sickness","name":"Ray of Sickness","nameTr":"Hastalık Işını","level":1,"castingTime":"1 action","concentration":false,"rounds":null},"spell:searing-smite":{"id":"searing-smite","name":"Searing Smite","nameTr":"Kavurucu Darbe","level":1,"castingTime":"1 bonus action","concentration":true,"rounds":10},"spell:summon-aberration":{"id":"summon-aberration","name":"Summon Aberration","nameTr":"Aberasyon Çağır","level":4,"castingTime":"1 action","concentration":true,"rounds":600},"spell:summon-construct":{"id":"summon-construct","name":"Summon Construct","nameTr":"Yapay Varlık Çağır","level":4,"castingTime":"1 action","concentration":true,"rounds":600},"spell:thorn-whip":{"id":"thorn-whip","name":"Thorn Whip","nameTr":"Dikenli Kırbaç","level":0,"castingTime":"1 action","concentration":false,"rounds":null}}$meta$::jsonb)
 on conflict(id) do update set data=excluded.data;
update public.adventure_rules_v74 a set data=a.data||r.value
 from jsonb_each($meta${"spell:acid-arrow":{"wizard":true,"ft":90},"spell:acid-splash":{"wizard":true,"ft":60},"spell:aid":{"legacy":"spell-20","ft":30},"spell:alarm":{"wizard":true,"ft":30,"area":{"type":"cube","size":20}},"spell:alter-self":{"wizard":true},"spell:animal-friendship":{"ft":30},"spell:animal-messenger":{"ft":30},"spell:animal-shapes":{"ft":30},"spell:animate-dead":{"wizard":true,"ft":10},"spell:animate-objects":{"wizard":true,"ft":120},"spell:antilife-shell":{"area":{"type":"sphere","size":10}},"spell:antimagic-field":{"wizard":true,"area":{"type":"sphere","size":10}},"spell:antipathy-sympathy":{"wizard":true,"ft":60,"area":{"type":"cube","size":200}},"spell:arcane-eye":{"wizard":true,"ft":30,"area":{"type":"sphere","size":30}},"spell:arcane-hand":{"wizard":true,"ft":120},"spell:arcane-lock":{"wizard":true,"ft":5},"spell:arcane-sword":{"wizard":true,"ft":60},"spell:arcanists-magic-aura":{"wizard":true,"ft":5},"spell:astral-projection":{"wizard":true,"ft":10},"spell:awaken":{"ft":5},"spell:bane":{"ft":30},"spell:banishment":{"legacy":"spell-39","wizard":true,"ft":60},"spell:barkskin":{"ft":5},"spell:beacon-of-hope":{"ft":30},"spell:bestow-curse":{"wizard":true,"ft":5},"spell:black-tentacles":{"wizard":true,"ft":90,"area":{"type":"cube","size":20}},"spell:blade-barrier":{"ft":90,"area":{"type":"line","size":100}},"spell:bless":{"legacy":"spell-10","ft":30},"spell:blight":{"wizard":true,"ft":30},"spell:blindness-deafness":{"wizard":true,"ft":30},"spell:blink":{"wizard":true},"spell:blur":{"wizard":true},"spell:burning-hands":{"wizard":true,"area":{"type":"cone","size":15}},"spell:call-lightning":{"legacy":"spell-35","ft":120,"area":{"type":"sphere","size":5}},"spell:calm-emotions":{"ft":60,"area":{"type":"sphere","size":20}},"spell:chain-lightning":{"wizard":true,"ft":150},"spell:charm-person":{"wizard":true,"ft":30},"spell:chill-touch":{"wizard":true,"ft":120},"spell:circle-of-death":{"wizard":true,"ft":150,"area":{"type":"sphere","size":60}},"spell:clairvoyance":{"wizard":true},"spell:clone":{"wizard":true,"ft":5},"spell:cloudkill":{"wizard":true,"ft":120,"area":{"type":"sphere","size":20}},"spell:color-spray":{"wizard":true,"area":{"type":"cone","size":15}},"spell:command":{"ft":60},"spell:comprehend-languages":{"wizard":true},"spell:compulsion":{"ft":30},"spell:cone-of-cold":{"wizard":true,"area":{"type":"cone","size":60}},"spell:confusion":{"legacy":"spell-44","wizard":true,"ft":90,"area":{"type":"sphere","size":10}},"spell:conjure-animals":{"ft":60},"spell:conjure-celestial":{"ft":90},"spell:conjure-elemental":{"wizard":true,"ft":90,"area":{"type":"cube","size":10}},"spell:conjure-fey":{"ft":90},"spell:conjure-minor-elementals":{"wizard":true,"ft":90},"spell:conjure-woodland-beings":{"ft":60},"spell:contact-other-plane":{"wizard":true},"spell:contagion":{"ft":5},"spell:contingency":{"wizard":true},"spell:continual-flame":{"wizard":true,"ft":5},"spell:control-water":{"wizard":true,"ft":300,"area":{"type":"cube","size":100}},"spell:control-weather":{"wizard":true},"spell:counterspell":{"legacy":"spell-29","wizard":true,"ft":60},"spell:create-food-and-water":{"ft":30},"spell:create-undead":{"wizard":true,"ft":10},"spell:create-or-destroy-water":{"ft":30,"area":{"type":"cube","size":30}},"spell:creation":{"wizard":true,"ft":30,"area":{"type":"cube","size":5}},"spell:cure-wounds":{"legacy":"spell-11","ft":5},"spell:dancing-lights":{"wizard":true,"ft":120},"spell:darkness":{"wizard":true,"ft":60,"area":{"type":"sphere","size":15}},"spell:darkvision":{"wizard":true,"ft":5},"spell:daylight":{"ft":60,"area":{"type":"sphere","size":60}},"spell:death-ward":{"ft":5},"spell:delayed-blast-fireball":{"wizard":true,"ft":150,"area":{"type":"sphere","size":20}},"spell:demiplane":{"wizard":true,"ft":60},"spell:detect-evil-and-good":{"area":{"type":"sphere","size":30}},"spell:detect-magic":{"legacy":"spell-19","wizard":true,"area":{"type":"sphere","size":30}},"spell:detect-poison-and-disease":{"area":{"type":"sphere","size":30}},"spell:detect-thoughts":{"legacy":"spell-28","wizard":true},"spell:dimension-door":{"legacy":"spell-40","wizard":true,"ft":500},"spell:disguise-self":{"wizard":true},"spell:disintegrate":{"wizard":true,"ft":60,"area":{"type":"cube","size":10}},"spell:dispel-magic":{"legacy":"spell-30","wizard":true,"ft":120},"spell:divine-word":{"ft":30},"spell:dominate-beast":{"ft":60},"spell:dominate-monster":{"wizard":true,"ft":60},"spell:dominate-person":{"wizard":true,"ft":60},"spell:dream":{"wizard":true},"spell:druidcraft":{"legacy":"spell-6","ft":30},"spell:earthquake":{"ft":500,"area":{"type":"sphere","size":100}},"spell:eldritch-blast":{"legacy":"spell-8","ft":120},"spell:enhance-ability":{"ft":5},"spell:enlarge-reduce":{"wizard":true,"ft":30},"spell:entangle":{"legacy":"spell-14","ft":90,"area":{"type":"cube","size":20}},"spell:enthrall":{"ft":60},"spell:etherealness":{"wizard":true},"spell:expeditious-retreat":{"wizard":true},"spell:eyebite":{"wizard":true},"spell:fabricate":{"wizard":true,"ft":120},"spell:faerie-fire":{"legacy":"spell-13","ft":60,"area":{"type":"cube","size":20}},"spell:faithful-hound":{"wizard":true,"ft":30},"spell:false-life":{"wizard":true},"spell:fear":{"wizard":true,"area":{"type":"cone","size":30}},"spell:feather-fall":{"wizard":true,"ft":60},"spell:feeblemind":{"wizard":true,"ft":150},"spell:find-familiar":{"wizard":true,"ft":10},"spell:find-steed":{"ft":30},"spell:find-traps":{"ft":120},"spell:finger-of-death":{"wizard":true,"ft":60},"spell:fire-bolt":{"legacy":"spell-7","wizard":true,"ft":120},"spell:fire-shield":{"wizard":true,"area":{"type":"sphere","size":5}},"spell:fire-storm":{"ft":150,"area":{"type":"cube","size":100}},"spell:fireball":{"legacy":"spell-31","wizard":true,"ft":150,"area":{"type":"sphere","size":20}},"spell:flame-strike":{"ft":60,"area":{"type":"cylinder","size":40}},"spell:flaming-sphere":{"wizard":true,"ft":60},"spell:flesh-to-stone":{"wizard":true,"ft":60},"spell:floating-disk":{"wizard":true,"ft":30},"spell:fly":{"legacy":"spell-32","wizard":true,"ft":5},"spell:fog-cloud":{"wizard":true,"ft":120,"area":{"type":"sphere","size":20}},"spell:forbiddance":{"ft":5,"area":{"type":"cube","size":40000}},"spell:forcecage":{"wizard":true,"ft":100,"area":{"type":"cube","size":20}},"spell:foresight":{"wizard":true,"ft":5},"spell:freedom-of-movement":{"ft":5},"spell:freezing-sphere":{"wizard":true,"ft":300,"area":{"type":"sphere","size":60}},"spell:gaseous-form":{"wizard":true,"ft":5},"spell:gate":{"wizard":true,"ft":60},"spell:geas":{"wizard":true,"ft":60},"spell:gentle-repose":{"wizard":true,"ft":5},"spell:giant-insect":{"ft":30},"spell:globe-of-invulnerability":{"wizard":true,"area":{"type":"sphere","size":10}},"spell:glyph-of-warding":{"wizard":true,"ft":5},"spell:goodberry":{"ft":5},"spell:grease":{"wizard":true,"ft":60,"area":{"type":"cube","size":10}},"spell:greater-invisibility":{"legacy":"spell-41","wizard":true,"ft":5},"spell:greater-restoration":{"legacy":"spell-45","ft":5},"spell:guardian-of-faith":{"ft":30,"area":{"type":"cylinder","size":10}},"spell:guards-and-wards":{"wizard":true,"ft":5,"area":{"type":"cube","size":2500}},"spell:guidance":{"legacy":"spell-4","ft":5},"spell:guiding-bolt":{"ft":120},"spell:gust-of-wind":{"wizard":true,"area":{"type":"line","size":60}},"spell:hallow":{"ft":5,"area":{"type":"sphere","size":60}},"spell:hallucinatory-terrain":{"wizard":true,"ft":300,"area":{"type":"cube","size":150}},"spell:harm":{"ft":60},"spell:haste":{"legacy":"spell-33","wizard":true,"ft":30},"spell:heal":{"ft":60},"spell:healing-word":{"legacy":"spell-12","ft":60},"spell:heat-metal":{"ft":60},"spell:hellish-rebuke":{"ft":60},"spell:heroes-feast":{"ft":30},"spell:heroism":{"ft":5},"spell:hideous-laughter":{"wizard":true,"ft":30},"spell:hold-monster":{"legacy":"spell-46","wizard":true,"ft":90},"spell:hold-person":{"legacy":"spell-22","wizard":true,"ft":60},"spell:holy-aura":{"area":{"type":"sphere","size":30}},"spell:hunters-mark":{"ft":90},"spell:hypnotic-pattern":{"legacy":"spell-36","wizard":true,"ft":120},"spell:ice-storm":{"wizard":true,"ft":300,"area":{"type":"cylinder","size":20}},"spell:identify":{"wizard":true,"ft":5},"spell:illusory-script":{"wizard":true,"ft":5},"spell:imprisonment":{"wizard":true,"ft":30},"spell:incendiary-cloud":{"wizard":true,"ft":150,"area":{"type":"sphere","size":20}},"spell:inflict-wounds":{"ft":5},"spell:insect-plague":{"ft":300,"area":{"type":"sphere","size":20}},"spell:instant-summons":{"wizard":true,"ft":5},"spell:invisibility":{"legacy":"spell-23","wizard":true,"ft":5},"spell:irresistible-dance":{"wizard":true,"ft":30},"spell:jump":{"wizard":true,"ft":5},"spell:knock":{"wizard":true,"ft":60},"spell:legend-lore":{"wizard":true},"spell:lesser-restoration":{"legacy":"spell-24","ft":5},"spell:levitate":{"wizard":true,"ft":60},"spell:light":{"legacy":"spell-1","wizard":true,"ft":5},"spell:lightning-bolt":{"wizard":true,"area":{"type":"line","size":100}},"spell:locate-creature":{"wizard":true},"spell:locate-object":{"wizard":true},"spell:longstrider":{"wizard":true,"ft":5},"spell:mage-armor":{"wizard":true,"ft":5},"spell:mage-hand":{"legacy":"spell-2","wizard":true,"ft":30},"spell:magic-circle":{"wizard":true,"ft":10,"area":{"type":"cylinder","size":10}},"spell:magic-jar":{"wizard":true},"spell:magic-missile":{"legacy":"spell-17","wizard":true,"ft":120},"spell:magic-mouth":{"wizard":true,"ft":30},"spell:magic-weapon":{"wizard":true,"ft":5},"spell:magnificent-mansion":{"wizard":true,"ft":300,"area":{"type":"cube","size":5}},"spell:major-image":{"wizard":true,"ft":120},"spell:mass-cure-wounds":{"legacy":"spell-47","ft":60,"area":{"type":"sphere","size":30}},"spell:mass-heal":{"ft":60},"spell:mass-healing-word":{"ft":60},"spell:mass-suggestion":{"wizard":true,"ft":60},"spell:maze":{"wizard":true,"ft":60},"spell:meld-into-stone":{"ft":5},"spell:mending":{"wizard":true,"ft":5},"spell:message":{"wizard":true,"ft":120},"spell:meteor-swarm":{"wizard":true,"area":{"type":"sphere","size":40}},"spell:mind-blank":{"wizard":true,"ft":5},"spell:minor-illusion":{"legacy":"spell-3","wizard":true,"ft":30},"spell:mirage-arcane":{"wizard":true,"area":{"type":"cube","size":5280}},"spell:mirror-image":{"wizard":true},"spell:mislead":{"wizard":true},"spell:misty-step":{"legacy":"spell-21","wizard":true},"spell:modify-memory":{"wizard":true,"ft":30},"spell:moonbeam":{"legacy":"spell-25","ft":120,"area":{"type":"cylinder","size":5}},"spell:move-earth":{"wizard":true,"ft":120,"area":{"type":"cone","size":40}},"spell:nondetection":{"wizard":true,"ft":5},"spell:passwall":{"wizard":true,"ft":30},"spell:phantasmal-killer":{"wizard":true,"ft":120},"spell:phantom-steed":{"wizard":true,"ft":30},"spell:planar-ally":{"ft":60},"spell:planar-binding":{"wizard":true,"ft":60},"spell:plane-shift":{"wizard":true,"ft":5},"spell:plant-growth":{"ft":150},"spell:poison-spray":{"wizard":true,"ft":10},"spell:polymorph":{"legacy":"spell-42","wizard":true,"ft":60},"spell:power-word-kill":{"wizard":true,"ft":60},"spell:power-word-stun":{"wizard":true,"ft":60},"spell:prayer-of-healing":{"ft":30},"spell:prestidigitation":{"wizard":true,"ft":10},"spell:prismatic-spray":{"wizard":true,"area":{"type":"cone","size":60}},"spell:prismatic-wall":{"wizard":true,"ft":60,"area":{"type":"line","size":90}},"spell:private-sanctum":{"wizard":true,"ft":120,"area":{"type":"cube","size":100}},"spell:programmed-illusion":{"wizard":true,"ft":120,"area":{"type":"cube","size":30}},"spell:project-image":{"wizard":true},"spell:protection-from-energy":{"wizard":true,"ft":5},"spell:protection-from-evil-and-good":{"wizard":true,"ft":5},"spell:protection-from-poison":{"ft":5},"spell:purify-food-and-drink":{"ft":10},"spell:raise-dead":{"legacy":"spell-48","ft":5},"spell:ray-of-enfeeblement":{"wizard":true,"ft":60},"spell:ray-of-frost":{"wizard":true,"ft":60},"spell:regenerate":{"ft":5},"spell:reincarnate":{"ft":5},"spell:remove-curse":{"wizard":true,"ft":5},"spell:resilient-sphere":{"wizard":true,"ft":30},"spell:resistance":{"ft":5},"spell:resurrection":{"ft":5},"spell:reverse-gravity":{"wizard":true,"ft":100,"area":{"type":"cylinder","size":50}},"spell:revivify":{"legacy":"spell-34","ft":5},"spell:rope-trick":{"wizard":true,"ft":5},"spell:sacred-flame":{"legacy":"spell-5","ft":60},"spell:sanctuary":{"ft":30},"spell:scorching-ray":{"wizard":true,"ft":120},"spell:scrying":{"wizard":true},"spell:secret-chest":{"wizard":true,"ft":5},"spell:see-invisibility":{"wizard":true},"spell:seeming":{"wizard":true,"ft":30},"spell:sending":{"wizard":true},"spell:sequester":{"wizard":true,"ft":5},"spell:shapechange":{"wizard":true},"spell:shatter":{"wizard":true,"ft":60,"area":{"type":"sphere","size":10}},"spell:shield":{"legacy":"spell-16","wizard":true},"spell:shield-of-faith":{"ft":60},"spell:shillelagh":{"ft":5},"spell:shocking-grasp":{"wizard":true,"ft":5},"spell:silence":{"ft":120,"area":{"type":"sphere","size":20}},"spell:silent-image":{"wizard":true,"ft":60,"area":{"type":"cube","size":15}},"spell:simulacrum":{"wizard":true,"ft":5},"spell:sleep":{"wizard":true,"ft":90,"area":{"type":"sphere","size":20}},"spell:sleet-storm":{"wizard":true,"ft":150,"area":{"type":"cylinder","size":40}},"spell:slow":{"wizard":true,"ft":120,"area":{"type":"cube","size":40}},"spell:spare-the-dying":{"ft":5},"spell:speak-with-dead":{"ft":10},"spell:speak-with-plants":{"area":{"type":"sphere","size":30}},"spell:spider-climb":{"wizard":true,"ft":5},"spell:spike-growth":{"ft":150,"area":{"type":"cylinder","size":20}},"spell:spirit-guardians":{"legacy":"spell-37"},"spell:spiritual-weapon":{"legacy":"spell-26","ft":60},"spell:stinking-cloud":{"wizard":true,"ft":90,"area":{"type":"sphere","size":20}},"spell:stone-shape":{"wizard":true,"ft":5},"spell:stoneskin":{"wizard":true,"ft":5},"spell:storm-of-vengeance":{"area":{"type":"sphere","size":360}},"spell:suggestion":{"wizard":true,"ft":30},"spell:sunbeam":{"wizard":true,"area":{"type":"line","size":60}},"spell:sunburst":{"wizard":true,"ft":150,"area":{"type":"cylinder","size":60}},"spell:symbol":{"wizard":true,"ft":5,"area":{"type":"cube","size":10}},"spell:telekinesis":{"wizard":true,"ft":60,"area":{"type":"sphere","size":30}},"spell:telepathic-bond":{"wizard":true,"ft":30},"spell:teleport":{"wizard":true,"ft":10,"area":{"type":"cube","size":10}},"spell:teleportation-circle":{"legacy":"spell-50","wizard":true,"ft":10,"area":{"type":"sphere","size":10}},"spell:thaumaturgy":{"ft":30},"spell:thunderwave":{"wizard":true,"area":{"type":"cube","size":15}},"spell:time-stop":{"wizard":true},"spell:tiny-hut":{"wizard":true,"area":{"type":"sphere","size":10}},"spell:tongues":{"wizard":true,"ft":5},"spell:transport-via-plants":{"ft":10},"spell:true-polymorph":{"wizard":true,"ft":30},"spell:true-resurrection":{"ft":5},"spell:true-seeing":{"wizard":true,"ft":5},"spell:true-strike":{"wizard":true,"ft":30},"spell:unseen-servant":{"wizard":true,"ft":60},"spell:vampiric-touch":{"wizard":true},"spell:vicious-mockery":{"ft":60},"spell:wall-of-fire":{"legacy":"spell-43","wizard":true,"ft":120,"area":{"type":"line","size":60}},"spell:wall-of-force":{"legacy":"spell-49","wizard":true,"ft":120},"spell:wall-of-ice":{"wizard":true,"ft":120,"area":{"type":"sphere","size":10}},"spell:wall-of-stone":{"wizard":true,"ft":120},"spell:wall-of-thorns":{"ft":120,"area":{"type":"line","size":60}},"spell:warding-bond":{"ft":5},"spell:water-breathing":{"wizard":true,"ft":30},"spell:water-walk":{"ft":30},"spell:web":{"legacy":"spell-27","wizard":true,"ft":60,"area":{"type":"cube","size":20}},"spell:weird":{"wizard":true,"ft":120,"area":{"type":"sphere","size":30}},"spell:wind-walk":{"ft":30},"spell:wind-wall":{"ft":120,"area":{"type":"line","size":50}},"spell:wish":{"wizard":true},"spell:word-of-recall":{"ft":5,"area":{"type":"sphere","size":5}},"spell:zone-of-truth":{"ft":60,"area":{"type":"sphere","size":15}},"spell:arms-of-hadar":{"area":{"type":"sphere","size":10}},"spell:compelled-duel":{"ft":30},"spell:conjure-barrage":{"area":{"type":"cone","size":60}},"spell:crown-of-madness":{"wizard":true,"ft":120},"spell:dissonant-whispers":{"ft":60},"spell:elemental-bane":{"wizard":true,"ft":90},"spell:elemental-weapon":{"ft":5},"spell:flame-arrows":{"wizard":true,"ft":5},"spell:grasping-vine":{"ft":30},"spell:hunger-of-hadar":{"ft":150,"area":{"type":"sphere","size":20}},"spell:mind-sliver":{"wizard":true,"ft":60},"spell:ray-of-sickness":{"wizard":true,"ft":60},"spell:summon-aberration":{"wizard":true,"ft":90},"spell:summon-construct":{"wizard":true,"ft":90},"spell:thorn-whip":{"ft":30}}$meta$::jsonb) r where a.id=r.key;
insert into public.adventure_rules_v74(id,data)
 select g.key,(select jsonb_agg(case when lvl=1 then null else rowval||jsonb_build_object('automatic',
 coalesce((select jsonb_agg(sp.key order by sp.key) from jsonb_each_text(g.value) sp where sp.value::int<lvl),'[]')) end order by lvl)
 from jsonb_array_elements(base.data) with ordinality a(rowval,lvl))
 from jsonb_each($meta${"casting:Cleric:Arcana":{"detect magic":1,"magic missile":1,"magic weapon":3,"arcanist's magic aura":3,"dispel magic":5,"magic circle":5,"arcane eye":7,"secret chest":7,"planar binding":9,"teleportation circle":9},"casting:Cleric:Peace":{"heroism":1,"sanctuary":1,"aid":3,"warding bond":3,"beacon of hope":5,"sending":5,"aura of purity":7,"resilient sphere":7,"greater restoration":9,"telepathic bond":9},"casting:Cleric:Twilight":{"faerie fire":1,"sleep":1,"moonbeam":3,"see invisibility":3,"aura of vitality":5,"tiny hut":5,"aura of life":7,"greater invisibility":7,"circle of power":9,"mislead":9},"casting:Paladin:Devotion":{"protection from evil and good":3,"sanctuary":3,"lesser restoration":5,"zone of truth":5,"beacon of hope":9,"dispel magic":9,"freedom of movement":13,"guardian of faith":13,"commune":17,"flame strike":17},"casting:Paladin:Ancients":{"ensnaring strike":3,"speak with animals":3,"moonbeam":5,"misty step":5,"plant growth":9,"protection from energy":9,"ice storm":13,"stoneskin":13,"commune with nature":17,"tree stride":17},"casting:Paladin:Vengeance":{"bane":3,"hunter's mark":3,"hold person":5,"misty step":5,"haste":9,"protection from energy":9,"banishment":13,"dimension door":13,"hold monster":17,"scrying":17},"casting:Paladin:Crown":{"command":3,"compelled duel":3,"warding bond":5,"zone of truth":5,"aura of vitality":9,"spirit guardians":9,"banishment":13,"guardian of faith":13,"circle of power":17,"geas":17},"casting:Paladin:Conquest":{"armor of agathys":3,"command":3,"hold person":5,"spiritual weapon":5,"bestow curse":9,"fear":9,"dominate beast":13,"stoneskin":13,"cloudkill":17,"dominate person":17},"casting:Paladin:Redemption":{"sanctuary":3,"sleep":3,"calm emotions":5,"hold person":5,"counterspell":9,"hypnotic pattern":9,"resilient sphere":13,"stoneskin":13,"hold monster":17,"wall of force":17},"casting:Paladin:Glory":{"guiding bolt":3,"heroism":3,"enhance ability":5,"magic weapon":5,"haste":9,"protection from energy":9,"compulsion":13,"freedom of movement":13,"commune":17,"flame strike":17},"casting:Paladin:Watchers":{"alarm":3,"detect magic":3,"moonbeam":5,"see invisibility":5,"counterspell":9,"nondetection":9,"aura of purity":13,"banishment":13,"hold monster":17,"scrying":17},"casting:Paladin:Oathbreaker":{"hellish rebuke":3,"inflict wounds":3,"crown of madness":5,"darkness":5,"animate dead":9,"bestow curse":9,"blight":13,"confusion":13,"contagion":17,"dominate person":17},"casting:Ranger:Gloom Stalker":{"disguise self":3,"rope trick":5,"fear":9,"greater invisibility":13,"seeming":17},"casting:Ranger:Horizon Walker":{"protection from evil and good":3,"misty step":5,"haste":9,"banishment":13,"teleportation circle":17},"casting:Ranger:Monster Slayer":{"protection from evil and good":3,"zone of truth":5,"magic circle":9,"banishment":13,"hold monster":17},"casting:Ranger:Fey Wanderer":{"charm person":3,"misty step":5,"dispel magic":9,"dimension door":13,"mislead":17},"casting:Ranger:Swarmkeeper":{"faerie fire":3,"mage hand":3,"web":5,"gaseous form":9,"arcane eye":13,"insect plague":17},"casting:Sorcerer:Aberrant Mind":{"arms of hadar":1,"dissonant whispers":1,"mind sliver":1,"calm emotions":3,"detect thoughts":3,"hunger of hadar":5,"sending":5,"black tentacles":7,"summon aberration":7,"telekinesis":9,"telepathic bond":9},"casting:Sorcerer:Clockwork Soul":{"alarm":1,"protection from evil and good":1,"aid":3,"lesser restoration":3,"dispel magic":5,"protection from energy":5,"freedom of movement":7,"summon construct":7,"greater restoration":9,"wall of force":9},"casting:Artificer:Alchemist":{"healing word":3,"ray of sickness":3,"flaming sphere":5,"acid arrow":5,"gaseous form":9,"mass healing word":9,"blight":13,"death ward":13,"cloudkill":17,"raise dead":17},"casting:Artificer:Artillerist":{"shield":3,"thunderwave":3,"scorching ray":5,"shatter":5,"fireball":9,"wind wall":9,"ice storm":13,"wall of fire":13,"cone of cold":17,"wall of force":17},"casting:Artificer:Battle Smith":{"heroism":3,"shield":3,"branding smite":5,"warding bond":5,"aura of vitality":9,"conjure barrage":9,"aura of purity":13,"fire shield":13,"banishing smite":17,"mass cure wounds":17},"casting:Artificer:Armorer":{"magic missile":3,"thunderwave":3,"mirror image":5,"shatter":5,"hypnotic pattern":9,"lightning bolt":9,"fire shield":13,"greater invisibility":13,"passwall":17,"wall of force":17}}$meta$::jsonb) g
 join public.adventure_rules_v74 base on base.id='casting:'||split_part(g.key,':',2)||':'
 on conflict(id) do update set data=excluded.data;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.campaign_systems_load_v83'::regproc),chr(13),'');
begin
 if strpos(body,$old$when expert then 2 else 1 end else 0 end;$old$)=0 then raise exception '85.4: campaign_systems_load_v83 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$when expert then 2 else 1 end else 0 end;$old$,$new$when expert then 2 else 1 end when ch->>'className'='Bard' and lvl>=2 then pb/2 else 0 end;$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.battle_token_move_v60'::regproc),chr(13),'');
begin
 if strpos(body,$old$  if not coalesce((fighter->>'turn')$old$)=0 then raise exception '85.4: battle_token_move_v60 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  if not coalesce((fighter->>'turn')$old$,$new$  if public.v74_incapacitated(fighter) or kadim_rules_854.blocked(st,
    (select data from public.campaign_tools_v74 where campaign_id=p_campaign),
    public.v74_character(st,fighter->>'characterId'),true) then raise exception 'Bu durumda hareket edemezsin';end if;
  if not coalesce((fighter->>'turn')$new$);
 if strpos(body,$old$  distance:=greatest(abs(old_x-p_x),abs(old_y-p_y))*5;
  if destination_difficult then distance:=distance*2; end if;$old$)=0 then raise exception '85.4: battle_token_move_v60 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  distance:=greatest(abs(old_x-p_x),abs(old_y-p_y))*5;
  if destination_difficult then distance:=distance*2; end if;$old$,$new$  distance:=kadim_rules_854.walk(battle,old_x,old_y,p_x,p_y,token_size);$new$);
 if strpos(body,$old$speed:=greatest(5,$old$)=0 then raise exception '85.4: battle_token_move_v60 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$speed:=greatest(5,$old$,$new$speed:=greatest(0,$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.tools_load_v74'::regproc),chr(13),'');
begin
 if strpos(body,$old$'log',coalesce((select jsonb_agg(x)$old$)=0 then raise exception '85.4: tools_load_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$'log',coalesce((select jsonb_agg(x)$old$,$new$'log',coalesce((select jsonb_agg(x-'done'-'selected')$new$);
 if strpos(body,$old$ return outd;$old$)=0 then raise exception '85.4: tools_load_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ return outd;$old$,$new$ return outd||jsonb_build_object('turns',coalesce((select jsonb_object_agg(a.key,a.value)
 from jsonb_each(d->'turns') a where exists(select from public.campaigns p cross join lateral jsonb_array_elements(p.state->'characters') ch
 where p.id=p_campaign and ch->>'id'=a.key and ch->>'userId'=u::text)),'{}'::jsonb));$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.combat_tools_sync_v74'::regproc),chr(13),'');
begin
 if strpos(body,$old$and new.state->'encounterRound' is not distinct from old.state->'encounterRound' then return new;$old$)=0 then raise exception '85.4: combat_tools_sync_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$and new.state->'encounterRound' is not distinct from old.state->'encounterRound' then return new;$old$,$new$and new.state->'encounterRound' is not distinct from old.state->'encounterRound'
    and new.state->'encounterActive' is not distinct from old.state->'encounterActive'
    and new.state#>>'{battleMap,combatId}' is not distinct from old.state#>>'{battleMap,combatId}' then return new;$new$);
 if strpos(body,$old$ if d is null or jsonb_array_length(coalesce(d->'effects','[]'))=0 then return new; end if;$old$)=0 then raise exception '85.4: combat_tools_sync_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ if d is null or jsonb_array_length(coalesce(d->'effects','[]'))=0 then return new; end if;$old$,$new$ if d is null then return new;end if;
 if jsonb_array_length(coalesce(d->'effects','[]'))>0 then
  for c in select z from jsonb_array_elements(new.state->'characters') z where z#>>'{resources,v854_rest}' is not null loop
   oldc:=public.v74_character(old.state,c->>'id');
   if oldc is not null and oldc#>>'{resources,v854_rest}' is distinct from c#>>'{resources,v854_rest}' then
    d:=kadim_rules_854.rest(d,c->>'id','long');
    update public.campaign_tools_v74 set data=d,updated_at=now() where campaign_id=new.id;
   end if;
  end loop;
 end if;
 if d ? 'turns' and kadim_rules_854.turn_reset(d,new.state,old.state) is distinct from d then
   d:=kadim_rules_854.turn_reset(d,new.state,old.state);
   update public.campaign_tools_v74 set data=d,updated_at=now() where campaign_id=new.id;
 end if;
 if jsonb_array_length(coalesce(d->'effects','[]'))=0 then return new;end if;$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('kadim_moderation_v85.character_choices_set'::regproc),chr(13),'');
begin
 if strpos(body,$old$  st:=jsonb_set(st,array['characters',idx::text,'preparedSpells'],coalesce(p_spells,'[]'::jsonb),true);$old$)=0 then raise exception '85.4: character_choices_set sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  st:=jsonb_set(st,array['characters',idx::text,'preparedSpells'],coalesce(p_spells,'[]'::jsonb),true);$old$,$new$  st:=jsonb_set(st,array['characters',idx::text],kadim_rules_854.choices(st#>array['characters',idx::text],coalesce(p_spells,'[]'::jsonb)),true);$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('kadim_moderation_v85.character_choices_set_v52'::regproc),chr(13),'');
begin
 if strpos(body,$old$  st:=jsonb_set(st,array['characters',idx::text,'preparedSpells'],coalesce(p_spells,'[]'::jsonb),true);$old$)=0 then raise exception '85.4: character_choices_set_v52 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  st:=jsonb_set(st,array['characters',idx::text,'preparedSpells'],coalesce(p_spells,'[]'::jsonb),true);$old$,$new$  st:=jsonb_set(st,array['characters',idx::text],kadim_rules_854.choices(st#>array['characters',idx::text],coalesce(p_spells,'[]'::jsonb)),true);$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.wizard_spellbook_set_v81'::regproc),chr(13),'');
begin
 if strpos(body,$old$replace(coalesce(x->>'id',x->>'sourceId',''),'v47-','')$old$)=0 then raise exception '85.4: wizard_spellbook_set_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$replace(coalesce(x->>'id',x->>'sourceId',''),'v47-','')$old$,$new$kadim_rules_854.sid(x)$new$);
 if strpos(body,$old$where id='spell:'||spell_id and coalesce$old$)=0 then raise exception '85.4: wizard_spellbook_set_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$where id='spell:'||spell_id and coalesce$old$,$new$where id='spell:'||spell_id and data->>'wizard'='true' and coalesce$new$);
 if strpos(body,$old$initial_setup:=coalesce$old$)=0 then raise exception '85.4: wizard_spellbook_set_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$initial_setup:=coalesce$old$,$new$if exists(select from jsonb_array_elements(coalesce(ch->'spellbookSpells','[]')||coalesce(ch->'preparedSpells','[]')) oldspell
 where not exists(select from public.adventure_rules_v74 where id='spell:'||kadim_rules_854.sid(oldspell) and data->>'wizard'='true')) then
  raise exception 'Eski veya özel büyü kaydı korunuyor. DM ile kontrol etmeden kitap değiştirilemez';end if;
initial_setup:=coalesce$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.wizard_rest_v82'::regproc),chr(13),'');
begin
 if strpos(body,$old$ d:=jsonb_set(coalesce(d,'{}'),'{log}'$old$)=0 then raise exception '85.4: wizard_rest_v82 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ d:=jsonb_set(coalesce(d,'{}'),'{log}'$old$,$new$ d:=kadim_rules_854.rest(d,p_character,p_kind);
 d:=jsonb_set(coalesce(d,'{}'),'{log}'$new$);
 if strpos(body,$old$rows:=rows-'v74_recovery'$old$)=0 then raise exception '85.4: wizard_rest_v82 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$rows:=rows-'v74_recovery'$old$,$new$ch:=ch||jsonb_build_object('tempHp',0);rows:=rows-'v854_endurance'-'v854_breath'-'v854_spell1'-'v854_spell2'-'v74_recovery'$new$);
 if strpos(body,$old$ rows:=coalesce(ch->'resources','{}');$old$)=0 then raise exception '85.4: wizard_rest_v82 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ rows:=coalesce(ch->'resources','{}');$old$,$new$ rows:=coalesce(ch->'resources','{}')-'v854_breath';$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.wizard_ritual_cast_v81'::regproc),chr(13),'');
begin
 if strpos(body,$old$replace(coalesce(x->>'id',x->>'sourceId',''),'v47-','')$old$)=0 then raise exception '85.4: wizard_ritual_cast_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$replace(coalesce(x->>'id',x->>'sourceId',''),'v47-','')$old$,$new$kadim_rules_854.sid(x)$new$);
 if strpos(body,$old$where id=p_campaign;if st is null$old$)=0 then raise exception '85.4: wizard_ritual_cast_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$where id=p_campaign;if st is null$old$,$new$where id=p_campaign for update;if st is null$new$);
 if strpos(body,$old$ d:=jsonb_set(coalesce(d,'{}'),'{log}'$old$)=0 then raise exception '85.4: wizard_ritual_cast_v81 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ d:=jsonb_set(coalesce(d,'{}'),'{log}'$old$,$new$ if kadim_rules_854.blocked(st,d,ch) then raise exception 'Bu durumda ritüel yapılamaz';end if;
 if exists(select from public.adventure_rules_v74 where id='spell:'||sid and data->>'concentration'='true') then
  d:=jsonb_set(d,'{effects}',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(d->'effects') x
    where not(coalesce(x->>'sourceId','')=ch->>'id' and coalesce((x->>'concentration')::boolean,false)))||
   jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'name',spell_name,'userId',u::text,'sourceId',ch->>'id','targets','[]'::jsonb,
    'visible',true,'createdAt',now(),'concentration',true,'remaining',(select data->'rounds' from public.adventure_rules_v74 where id='spell:'||sid))));
  d:=kadim_rules_854.rest(d,null,'short');
 end if;
 d:=jsonb_set(coalesce(d,'{}'),'{log}'$new$);
 execute body;
end $patch$;

-- Keep signature, session checks and grants. Abort on an unexpected definition.
do $patch$
declare body text:=replace(pg_get_functiondef('public.tools_action_v74'::regproc),chr(13),'');
begin
 if strpos(body,$old$'cast','resource','ability','roll'$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$'cast','resource','ability','roll'$old$,$new$'cast','resource','ability','turn_use','ancestry','trait','roll'$new$);
 if strpos(body,$old$'cast','resource','ability','downtime_request','rest'$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$'cast','resource','ability','downtime_request','rest'$old$,$new$'cast','resource','ability','turn_use','ancestry','trait','permit','downtime_request','rest'$new$);
 if strpos(body,$old$if not isdm and p_action in ('cast','resource') and public.v74_incapacitated(c)$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$if not isdm and p_action in ('cast','resource') and public.v74_incapacitated(c)$old$,$new$if p_action in ('cast','resource','turn_use','trait','ability') and kadim_rules_854.blocked(s,d,c)
   and not (isdm and p_action='trait' and coalesce(p_payload->>'trait','')='endurance')
   and not (p_action in ('cast','turn_use') and coalesce((d#>>array['turns',cid,'override'])::boolean,false))$new$);
 if strpos(body,$old$ if p_action='cast' then$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ if p_action='cast' then$old$,$new$ if p_action='turn_use' then
  if not coalesce((s->>'encounterActive')::boolean,false) or coalesce(p_payload->>'kind','') not in ('action','reaction','bonus') then raise exception 'Aktif savaş ve aksiyon türü gerekli';end if;
  d:=kadim_rules_854.spend(s,d,c,p_payload->>'kind');
  mode:=case p_payload->>'kind' when 'action' then 'Aksiyon' when 'bonus' then 'Bonus aksiyon' else 'Tepki' end;
 elsif p_action='permit' then
  if not isdm then raise exception 'DM izni gerekir';end if;
  if p_payload->>'kind'='choices' then
   c:=c||jsonb_build_object('resources',coalesce(c->'resources','{}')||'{"v854_edit":1}'::jsonb);
   s:=public.v74_put_character(s,c);changed_state:=true;mode:='Büyü düzenleme izni';
  else
   d:=d||jsonb_build_object('turns',coalesce(d->'turns','{}')||jsonb_build_object(cid,coalesce(d#>array['turns',cid],'{}')||'{"override":true}'::jsonb));
   mode:='DM istisnası · tek kullanım';
  end if;
 elsif p_action='ancestry' then
  id:=p_payload->>'spellId';
  if c->>'species' is distinct from 'Elf' or c->>'subspecies' is distinct from 'High Elf' or not exists(
   select from public.adventure_rules_v74 ar where ar.id='spell:'||(p_payload->>'spellId') and ar.data->>'wizard'='true' and ar.data->>'level'='0'
  ) then raise exception 'High Elf için bir Wizard cantrip seç';end if;
  if not isdm and coalesce(c->>'ancestryCantrip','')<>'' then raise exception 'Tür cantrip seçimi kilitli';end if;
  c:=c||jsonb_build_object('ancestryCantrip',id);s:=public.v74_put_character(s,c);changed_state:=true;mode:='High Elf · '||id;
 elsif p_action='trait' then
  id:=p_payload->>'trait';rows:=coalesce(c->'resources','{}');
  if id='breath' and c->>'species'='Dragonborn' then
   if rows ? 'v854_breath' then raise exception 'Nefes için dinlenmelisin';end if;
   d:=kadim_rules_854.spend(s,d,c,'action');rows:=rows||'{"v854_breath":1}'::jsonb;
   mode:='Nefes · '||case when lv>=16 then 5 when lv>=11 then 4 when lv>=6 then 3 else 2 end||'d6 · DM kurtarma ve hasar';
  elsif id='endurance' and c->>'species'='Half-Orc' and (c->>'hp')::int=0 and not rows ? 'v854_endurance' then
   if not isdm then raise exception 'DM anında ölüm olmadığını doğrulamalı';end if;
   rows:=rows||'{"v854_endurance":1}'::jsonb;c:=c||'{"hp":1}'::jsonb;
   s:=jsonb_set(s,'{encounter}',(select coalesce(jsonb_agg(case when e->>'characterId'=cid then e||'{"hp":1}'::jsonb else e end),'[]') from jsonb_array_elements(s->'encounter') e));
   mode:='Relentless Endurance · 1 can';
  else raise exception 'Tür özelliği kullanılamıyor';end if;
  c:=c||jsonb_build_object('resources',rows);s:=public.v74_put_character(s,c);changed_state:=true;
 elsif p_action='resolve' then
  if not isdm then raise exception 'Sonucu yalnızca DM uygulayabilir';end if;
  id:=p_payload->>'logId';mode:=p_payload->>'target';
  select e into rowd from jsonb_array_elements(d->'log') e where e->>'id'=id and e ? 'spellId';
  if rowd is null or mode is null or not (rowd->'selected' ? mode) or coalesce(rowd->'done','[]') ? mode then raise exception 'Hedef yok veya zaten işlendi';end if;
  if left(mode,2)='c:' then c:=public.v74_character(s,substr(mode,3));
  else select e into c from jsonb_array_elements(s->'encounter') e where e->>'id'=substr(mode,3) and coalesce(e->>'characterId','')='';end if;
  if c is null or (c->>'hp')::int is distinct from (p_payload->>'hp')::int or coalesce((c->>'tempHp')::int,0) is distinct from (p_payload->>'tempHp')::int then raise exception 'Hedefin canı değişti. Yeniden aç.';end if;
  amount:=(p_payload->>'delta')::int;
  if amount is null or abs(amount)>100000 then raise exception 'Geçersiz can değişimi';end if;
  if amount<>0 then
   a:=coalesce((c->>'tempHp')::int,0);b:=least(greatest(a,0),greatest(0,-amount));
   n:=greatest(0,least(coalesce((c->>'maxHp')::int,99999),(c->>'hp')::int+amount+b));
   c:=c||jsonb_build_object('hp',n,'tempHp',a-b);
   if left(mode,2)='c:' then s:=public.v74_put_character(s,c);end if;
   s:=jsonb_set(s,'{encounter}',(select coalesce(jsonb_agg(case when 'c:'||(e->>'characterId')=mode or 'e:'||(e->>'id')=mode then e||jsonb_build_object('hp',n,'tempHp',a-b) else e end),'[]') from jsonb_array_elements(s->'encounter') e));
   changed_state:=true;
  end if;
  rowd:=rowd||jsonb_build_object('done',coalesce(rowd->'done','[]')||jsonb_build_array(mode),'text',(rowd->>'text')||' · '||case when amount=0 then 'DM onayı' else amount::text||' HP' end);
  select jsonb_agg(case when z->>'id'=id then rowd else z end) into rows from jsonb_array_elements(d->'log') z;
  d:=jsonb_set(d,'{log}',rows);
 elsif p_action='cast' then$new$);
 if strpos(body,$old$  if not available or cfg is null then$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  if not available or cfg is null then$old$,$new$  if coalesce((p_payload->>'innate')::boolean,false) then
   if not coalesce(((c->>'species'='Elf' and c->>'subspecies'='Drow') and rule->>'id' in ('darkness','dancing-lights','faerie-fire')) or
    ((c->>'species'='Tiefling' and c->>'subspecies'='Infernal') and rule->>'id' in ('darkness','thaumaturgy','hellish-rebuke')),false)
    or lv<(case when rule->>'id'='darkness' then 5 when rule->>'level'='0' then 1 else 3 end) then raise exception 'Bu tür büyüsü açık değil';end if;
   id:='v854_spell'||(rule->>'level');
   if rule->>'level'<>'0' then
    if coalesce(c->'resources','{}') ? id then raise exception 'Tür büyüsü için uzun dinlenme gerekli';end if;
    c:=c||jsonb_build_object('resources',coalesce(c->'resources','{}')||jsonb_build_object(id,1));
   end if;
   available:=true;cfg:=coalesce(cfg,'{}');
  end if;
  if c->>'species'='Elf' and c->>'subspecies'='High Elf' and c->>'ancestryCantrip'=rule->>'id' and rule->>'level'='0' then
   available:=true;cfg:=coalesce(cfg,'{}');
  end if;
  if not available or cfg is null then$new$);
 if strpos(body,$old$  if coalesce((s->>'encounterActive')::boolean,false) and not isdm then$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  if coalesce((s->>'encounterActive')::boolean,false) and not isdm then$old$,$new$  all_targets:=coalesce((d#>>array['turns',cid,'override'])::boolean,false);
  if coalesce((s->>'encounterActive')::boolean,false) and not isdm and not all_targets then$new$);
 if strpos(body,$old$  if (rule->>'level')::integer=0 then$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  if (rule->>'level')::integer=0 then$old$,$new$  if coalesce((p_payload->>'innate')::boolean,false) then
   slot:=case when rule->>'id'='hellish-rebuke' then 2 else (rule->>'level')::int end;
  elsif (rule->>'level')::integer=0 then$new$);
 if strpos(body,$old$  concentration:=coalesce((rule->>'concentration')::boolean,false);$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  concentration:=coalesce((rule->>'concentration')::boolean,false);$old$,$new$  c:=kadim_rules_854.cast_check(s,c,rule,p_payload,all_targets);
  d:=kadim_rules_854.spend(s,d,c,case when lower(rule->>'castingTime') like '%reaction%' then 'reaction'
    when lower(rule->>'castingTime') like '%bonus%' then 'bonus' else 'action' end,(rule->>'level')::int);
  concentration:=coalesce((rule->>'concentration')::boolean,false);$new$);
 if strpos(body,$old$'text',(c->>'name')||' · '||(rule->>'nameTr')||case when slot=0$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$'text',(c->>'name')||' · '||(rule->>'nameTr')||case when slot=0$old$,$new$'spellId',rule->>'id','innate',p_payload->'innate','caster',cid,'slot',slot,'selected',targets,
   'text',(c->>'name')||' · '||(rule->>'nameTr')||case when all_targets then ' · DM istisnası' else '' end||case when coalesce((p_payload->>'innate')::boolean,false) then ' · tür büyüsü' when slot=0$new$);
 if strpos(body,$old$  id:=rule->>'id';maxuse:=$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  id:=rule->>'id';maxuse:=$old$,$new$  if rule->>'id'='v74_recovery' then raise exception 'Arcane Recovery için kitapta geri alınacak yuvaları seç';end if;
  if rule->>'id' in ('v74_surge','v74_rage','v74_secondwind','v74_inspiration','v74_layhands','v74_sense') then
   d:=kadim_rules_854.spend(s,d,c,case when rule->>'id'='v74_surge' then 'surge' when rule->>'id' in ('v74_layhands','v74_sense') then 'action' else 'bonus' end);
   if rule->>'id'<>'v74_layhands' and coalesce((p_payload->>'amount')::int,1)<>1 then raise exception 'Her işlemde bir kullanım harca';end if;
  end if;
  id:=rule->>'id';maxuse:=$new$);
 if strpos(body,$old$  if mode='long' then for n in 6..9$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$  if mode='long' then for n in 6..9$old$,$new$  if c->>'className'='Wizard' then raise exception 'Wizard dinlenme işlemini kullan';end if;
  rows:=rows-'v854_breath';d:=kadim_rules_854.rest(d,cid,mode);
  if mode='long' then
   rows:=(rows-'v854_endurance'-'v854_spell1'-'v854_spell2')||'{"v854_prepare":1}'::jsonb;
   c:=c||'{"tempHp":0}'::jsonb;
  end if;
  if mode='long' then for n in 6..9$new$);
 if strpos(body,$old$   firstdie:=case mode$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$   firstdie:=case mode$old$,$new$   c:=public.v74_character(s,rowd->>'characterId');
   if c->>'species'='Halfling' then
    if a=1 then a:=floor(random()*20)::int+1;
    elsif b=1 and mode<>'normal' then b:=floor(random()*20)::int+1;end if;
   end if;
   firstdie:=case mode$new$);
 if strpos(body,$old$ -- Incapacitating manual$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$ -- Incapacitating manual$old$,$new$ if p_action in ('turn_use','permit','ancestry','trait') then
  d:=jsonb_set(d,'{log}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'userId',c->>'userId','text',(c->>'name')||' · '||mode,'createdAt',tstamp,'public',true))||coalesce(d->'log','[]'));
 end if;
 -- Incapacitating manual$new$);
 if strpos(body,$old$and (blocker->'targets') ? ('c:'||(z->>'sourceId'))$old$)=0 then raise exception '85.4: tools_action_v74 sürümü uyuşmuyor';end if;
 body:=replace(body,$old$and (blocker->'targets') ? ('c:'||(z->>'sourceId'))$old$,$new$and ((blocker->'targets') ? ('c:'||(z->>'sourceId')) or exists(select from jsonb_array_elements(s->'encounter') fighter where fighter->>'characterId'=z->>'sourceId' and blocker->'targets' ? ('e:'||(fighter->>'id'))))$new$);
 execute body;
end $patch$;
