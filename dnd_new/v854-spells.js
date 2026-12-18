/* Supplements are append-only; old saved IDs stay valid. Grants belong to a class + subclass pair. */
(function(root){
 'use strict';
 const catalog=root.V47_SPELLS.map(s=>({...s}));
 const change=(id,add,remove,school)=>{
  const s=catalog.find(row=>row.id===id);
  if(add)s.classes=[...new Set([...s.classes,add])];
  if(remove)s.classes=s.classes.filter(cl=>cl!==remove);
  if(school){s.school=school;s.schoolTr=catalog.find(row=>row!==s&&row.school===school).schoolTr;}
 };
 change('faerie-fire','Bard');change('divination','Cleric','Druid');change('meld-into-stone','Druid');
 change('arcane-eye',null,'Cleric');change('create-food-and-water',null,'Druid');
 change('mass-cure-wounds',null,null,'Evocation');change('mass-heal',null,null,'Evocation');change('revivify',null,null,'Necromancy');
 const additions=`Armor of Agathys|Agathys Zırhı|1|Abjuration|a|Self|1 hour|VSM||Warlock|Yuva başına 5 geçici can. Sürerken yakın isabet alırsan saldırgana aynı tutarda soğuk hasarı.|Su
Arms of Hadar|Hadar’ın Kolları|1|Conjuration|a|Self (10 feet)|Instantaneous|VS|STR|Warlock|10 ft çevrende 2d6 nekrotik. Başarısız hedef sonraki turuna kadar tepki veremez; başarıda yarım hasar.
Aura of Life|Yaşam Aurası|4|Abjuration|a|Self (30 feet)|*10 minutes|V||Paladin|30 ft içinde nekrotik direnç ve maksimum can koruması. Turuna 0 canda başlayan canlı müttefik 1 can alır.
Aura of Purity|Arınma Aurası|4|Abjuration|a|Self (30 feet)|*10 minutes|V||Paladin|30 ft içinde hastalıktan korur; zehir direnci ve belirli durumlara karşı kurtarma avantajı sağlar.
Aura of Vitality|Canlılık Aurası|3|Evocation|a|Self (30 feet)|*1 minute|V||Paladin|Sürerken bonus aksiyonla 30 ft içindeki bir hedefi 2d6 iyileştir.
Banishing Smite|Sürgün Darbesi|5|Abjuration|b|Self|*1 minute|V||Paladin|Sonraki silah isabeti +5d10 kuvvet hasarı. Hedef 50 veya daha az cana düşerse sürgünü DM çözer.
Circle of Power|Kudret Çemberi|5|Abjuration|a|Self (30 feet)|*10 minutes|V||Paladin|30 ft içindeki dostlara büyüsel etkilere karşı kurtarma avantajı. Başarılı yarım hasar kurtarmalarında hasarı sıfırla.
Compelled Duel|Zorunlu Düello|1|Enchantment|b|30 feet|*1 minute|V|WIS|Paladin|Başarısız hedef başkalarına dezavantajla saldırır. 30 ft dışına çıkmak için yeniden kurtarma gerekir.
Conjure Barrage|Mermi Yağmuru|3|Conjuration|a|Self (60-foot cone)|Instantaneous|VSM|DEX|Ranger|Mermi veya silah türünde 60 ft koniye 3d8 hasar. Başarıda yarısı.|Büyüsüz mermi veya fırlatılan silah
Crown of Madness|Delilik Tacı|2|Enchantment|a|120 feet|*1 minute|VS|WIS|Bard,Sorcerer,Warlock,Wizard|İnsansı hedefin yakın saldırısını yönlendir. Sonraki turlarda kontrolü sürdürmek aksiyon ister.
Crusader’s Mantle|Haçlı Sancağı|3|Evocation|a|Self (30 feet)|*1 minute|V||Paladin|30 ft içindeki dostların silah isabetlerine 1d4 ışınım hasarı ekle.
Destructive Wave|Yıkıcı Dalga|5|Evocation|a|Self (30 feet)|Instantaneous|V|CON|Paladin|Seçili hedeflere 5d6 gök gürültüsü ve 5d6 ışınım veya nekrotik. Başarısız hedefler düşer; başarıda yarım.
Dissonant Whispers|Uyumsuz Fısıltılar|1|Enchantment|a|60 feet|Instantaneous|V|WIS|Bard|3d6 psişik hasar. Başarısız hedef mevcut tepkisiyle uzaklaşır, başarıda yalnızca yarım hasar.
Elemental Bane|Element Laneti|4|Transmutation|a|90 feet|*1 minute|VS|CON|Druid,Warlock,Wizard|Seçilen element direncini kaldır. Her tur o türden ilk hasara 2d6 daha ekle.
Elemental Weapon|Element Silahı|3|Transmutation|a|Touch|*1 hour|VS||Paladin|Büyüsüz bir silah +1 isabet ve seçilen türde 1d4 ek hasar kazanır.
Ensnaring Strike|Sarmaşık Darbesi|1|Conjuration|b|Self|*1 minute|V|STR|Ranger|Sonraki silah isabetinde sarmaşıklar hedefi tutar. Bağlıyken tur başına 1d6 delici hasar.
Flame Arrows|Alev Okları|3|Transmutation|a|Touch|*1 hour|VS||Druid,Ranger,Sorcerer,Wizard|Sadaktan çekilen en çok 12 mühimmatın isabetine 1d6 ateş ekle.
Grasping Vine|Yakalayan Sarmaşık|4|Conjuration|b|30 feet|*1 minute|VS|DEX|Druid,Ranger|Sarmaşıktan 30 ft içindeki hedefi 20 ft çek. Sonraki turlarda bonus aksiyonla tekrarla.
Hunger of Hadar|Hadar’ın Açlığı|3|Conjuration|a|150 feet|*1 minute|VSM|DEX|Warlock|20 ft yarıçapta karanlık ve zor arazi. İçeride başlayan turda 2d6 soğuk; bitirirken başarısız kurtarmada 2d6 asit.|Ahtapot dokunacı
Mind Sliver|Zihin Kıymığı|0|Enchantment|a|60 feet|1 round|V|INT|Sorcerer,Warlock,Wizard|1d6 psişik. Sonraki turunun sonuna dek hedefin ilk kurtarma atışından 1d4 düş.
Ray of Sickness|Hastalık Işını|1|Necromancy|a|60 feet|Instantaneous|VS|CON|Sorcerer,Wizard|Menzilli isabette 2d8 zehir. Başarısız kurtarmada sonraki turunun sonuna kadar zehirlenme.
Searing Smite|Kavurucu Darbe|1|Evocation|b|Self|*1 minute|V|CON|Paladin|Sonraki yakın silah isabetine 1d6 ateş ekle. Alev sürerken hedef tur başında kurtarma dener.
Summon Aberration|Aberasyon Çağır|4|Conjuration|a|90 feet|*1 hour|VSM||Warlock,Wizard|Bir aberasyon ruhu çağır. Biçim ve niteliklerini DM ile belirle.|400 GP değerinde özel kap
Summon Construct|Yapay Varlık Çağır|4|Conjuration|a|90 feet|*1 hour|VSM||Wizard|Bir yapay ruh çağır. Kil, metal veya taş biçimini DM ile seç.|400 GP değerinde işlemeli kilit kutusu
Thorn Whip|Dikenli Kırbaç|0|Transmutation|a|30 feet|Instantaneous|VSM||Druid|Yakın büyü isabetinde 1d6 delici hasar. En çok Large hedefi 10 ft çekebilirsin.|Dikenli bitki sapı`;
 for(const row of additions.split('\n')){
  const [name,nameTr,lv,school,t,range,duration,parts,save,classes,description,materialTr='']=row.split('|');
  const id=name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  const size={'arms-of-hadar':10,'conjure-barrage':60,'hunger-of-hadar':20}[id];
  catalog.push({id,name,nameTr,level:+lv,school,schoolTr:catalog.find(x=>x.school===school).schoolTr,classes:classes.split(','),subclasses:[],
    range,castingTime:t==='a'?'1 action':'1 bonus action',duration:duration.replace('*','Concentration, up to '),concentration:duration.startsWith('*'),ritual:false,
    components:[...parts],materialTr,materialSource:'',save,saves:save?[save]:[],attackType:id==='thorn-whip'?'melee':id==='ray-of-sickness'?'ranged':'',area:size?{type:id==='conjure-barrage'?'cone':'sphere',size}:null,description,higher:''});
 }
 root.V47_SPELLS=Object.freeze(catalog.map(Object.freeze));
 const key=x=>x.toLowerCase().replace(/[^a-z0-9]/g,'');
 const map=new Map(catalog.map(s=>[key(s.name),s.name]));
 const aliases={nystulsmagicaura:'arcanistsmagicaura',leomundssecretchest:'secretchest',otilukesresilientsphere:'resilientsphere',rarystelepathicbond:'telepathicbond',leomundstinyhut:'tinyhut'};
 root.v854Alias=n=>map.get(aliases[key(n)]||key(n))||n;
 const grants=`Paladin:Devotion|Protection from Evil and Good|Sanctuary|Lesser Restoration|Zone of Truth|Beacon of Hope|Dispel Magic|Freedom of Movement|Guardian of Faith|Commune|Flame Strike
Paladin:Ancients|Ensnaring Strike|Speak with Animals|Moonbeam|Misty Step|Plant Growth|Protection from Energy|Ice Storm|Stoneskin|Commune with Nature|Tree Stride
Paladin:Vengeance|Bane|Hunter's Mark|Hold Person|Misty Step|Haste|Protection from Energy|Banishment|Dimension Door|Hold Monster|Scrying
Paladin:Crown|Command|Compelled Duel|Warding Bond|Zone of Truth|Aura of Vitality|Spirit Guardians|Banishment|Guardian of Faith|Circle of Power|Geas
Paladin:Conquest|Armor of Agathys|Command|Hold Person|Spiritual Weapon|Bestow Curse|Fear|Dominate Beast|Stoneskin|Cloudkill|Dominate Person
Paladin:Redemption|Sanctuary|Sleep|Calm Emotions|Hold Person|Counterspell|Hypnotic Pattern|Resilient Sphere|Stoneskin|Hold Monster|Wall of Force
Paladin:Glory|Guiding Bolt|Heroism|Enhance Ability|Magic Weapon|Haste|Protection from Energy|Compulsion|Freedom of Movement|Commune|Flame Strike
Paladin:Watchers|Alarm|Detect Magic|Moonbeam|See Invisibility|Counterspell|Nondetection|Aura of Purity|Banishment|Hold Monster|Scrying
Paladin:Oathbreaker|Hellish Rebuke|Inflict Wounds|Crown of Madness|Darkness|Animate Dead|Bestow Curse|Blight|Confusion|Contagion|Dominate Person
Artificer:Alchemist|Healing Word|Ray of Sickness|Flaming Sphere|Acid Arrow|Gaseous Form|Mass Healing Word|Blight|Death Ward|Cloudkill|Raise Dead
Artificer:Artillerist|Shield|Thunderwave|Scorching Ray|Shatter|Fireball|Wind Wall|Ice Storm|Wall of Fire|Cone of Cold|Wall of Force
Artificer:Battle Smith|Heroism|Shield|Branding Smite|Warding Bond|Aura of Vitality|Conjure Barrage|Aura of Purity|Fire Shield|Banishing Smite|Mass Cure Wounds
Artificer:Armorer|Magic Missile|Thunderwave|Mirror Image|Shatter|Hypnotic Pattern|Lightning Bolt|Fire Shield|Greater Invisibility|Passwall|Wall of Force
Ranger:Gloom Stalker|Disguise Self|Rope Trick|Fear|Greater Invisibility|Seeming
Ranger:Horizon Walker|Protection from Evil and Good|Misty Step|Haste|Banishment|Teleportation Circle
Ranger:Monster Slayer|Protection from Evil and Good|Zone of Truth|Magic Circle|Banishment|Hold Monster
Ranger:Fey Wanderer|Charm Person|Misty Step|Dispel Magic|Dimension Door|Mislead
Ranger:Swarmkeeper|Faerie Fire|Web|Gaseous Form|Arcane Eye|Insect Plague
Sorcerer:Clockwork Soul|Alarm|Protection from Evil and Good|Aid|Lesser Restoration|Dispel Magic|Protection from Energy|Freedom of Movement|Summon Construct|Greater Restoration|Wall of Force
Sorcerer:Aberrant Mind|Arms of Hadar|Dissonant Whispers|Calm Emotions|Detect Thoughts|Hunger of Hadar|Sending|Black Tentacles|Summon Aberration|Telekinesis|Telepathic Bond`;
 const lookup=new Map(grants.split('\n').map(row=>{const [k,...names]=row.split('|');return [k,names.map(root.v854Alias)]}));
 root.v854Grants=c=>{
   const names=lookup.get(c.className+':'+c.subclass)||[],lv=+c.level||1;
   const n=c.className==='Sorcerer'?Math.ceil(lv/2)*2:lv<3?0:(1+Math.floor((lv-1)/4))*(c.className==='Ranger'?1:2);
   const result=names.slice(0,n);
   if(c.className==='Ranger'&&c.subclass==='Swarmkeeper'&&lv>=3)result.push('Mage Hand');
   if(c.className==='Sorcerer'&&c.subclass==='Aberrant Mind')result.push('Mind Sliver');
   return result;
 };
})(window);
