# Kadim Masa Defteri

Kadim Masa Defteri; D&D 5e 2014 kampanyaları için DM ve oyuncu panelleri, karakter yönetimi, envanter, market, görev, harita, savaş alanı ve kural katalogları sunan web uygulamasıdır.

## Güncel sürüm

- Ürün sürümü: **3.12.3**
- Build/modül sürümü: **v85.3 / Build 85.3**
- Son paket: eşzamanlı kayıt, yedek doğrulama ve oyun ekranı düzeltmeleri
- Mimari: statik HTML/CSS, klasik global JavaScript ve Supabase RPC

Güncel teknik gerçekler için [`PROJECT_STATE.md`](PROJECT_STATE.md), görevden dosyaya gitmek için [`PROJECT_INDEX.md`](PROJECT_INDEX.md), eski sürümlerin ayrıntıları için [`CHANGELOG.md`](CHANGELOG.md) kullanılır.

## Çalıştırma

1. `config.js` içindeki Supabase ayarlarının hedef ortamı gösterdiğini doğrula.
2. Klasörü statik bir web sunucusuyla aç. Dosyayı doğrudan `file://` ile açmak yerine localhost kullan.
3. Yeni kurulumda `supabase-setup.sql` dosyasını, ardından gereken sürümlü SQL güncellemelerini sırayla çalıştır.
4. Güncel kurulum için `v53-update.sql`, `v56-update.sql`, `v59-update.sql`, `v60-update.sql`, `v61-update.sql`, `v66-update.sql`, `v67-update.sql`, `v68-update.sql`, `v69-update.sql`, `v70-update.sql`, `v73-update.sql`, `v74-update.sql`, `v77-update.sql`, `v81-update.sql`, `v82-update.sql`, `v83-update.sql`, `livekit-token` ve `kadim-admin` Edge Function'larını kontrol et.
5. Tarayıcı önbelleği eski dosyaları tutuyorsa `Ctrl + Shift + R` yap.

> SQL dosyalarını tekrar çalıştırmadan önce içeriğini ve hedef Supabase projesini kontrol et. Canlı veriye karşı körlemesine SQL çalıştırma.

Build 85 dağıtımı: önce `20261128103415_account_moderation_v85.sql` ve
`20261128105024_player_feedback_v85.sql`, sonra Build 85
web dosyaları. Yeni istemci yayımlandıktan sonra `20261128103422_require_legacy_game_sessions_v85.sql`
ile eski oyun RPC’lerine oturum zorunluluğunu uygula ve `kadim-admin` Edge Function’ını yayımla.
Önceden açık sekmeler sayfayı yenilemelidir. Eski `admin-update.sql` dosyasını yeniden
çalıştırmak gerekli değildir.

Build 85.1 dağıtımı: `20261128105923_staff_room_controls_v86.sql` sonrasında
`kadim-admin` Edge Function’ını ve web dosyalarını yayımla. Admin odanın DM’ini
devralmaz; odada yapılan yönetim işlemleri ayrı kaydedilir. Aktiflik, son 90
saniyede odayı açık tutan geçerli oyuncu oturumuna dayanır.

Build 85.2 dağıtımı: `20261128112603_admin_co_dm_v88.sql` sonrasında
`kadim-admin` Edge Function’ını ve web dosyalarını yayımla. İkinci DM oturumu
yalnız seçilen odaya erişir. Normal oyun ekranını ve v31 birleştirmeli kaydı
kullanır. Oda ve denetim kaydı silme ikinci DM oturumuna kapalıdır.

Build 85.3 dağıtımı: v83 ve v88 sonrasında `supabase/migrations/20261217202428_kadim_save_integrity_v853.sql` dosyasını uygula, ardından web dosyalarını yayımla. İşlevler mevcut tablolarda çalışır; önceki SQL paketlerini tekrar çalıştırma. Eski istemciden gelen sürümsüz toplu sistem kaydı reddedilir; masadaki açık sekmeleri yenile.

## Geliştirme akışı

1. Önce [`AGENTS.md`](AGENTS.md) ve [`PROJECT_STATE.md`](PROJECT_STATE.md) oku.
2. İstek için [`PROJECT_INDEX.md`](PROJECT_INDEX.md) içindeki tek modül rotasını seç.
3. Yalnız o rotadaki dosyaları ve doğrudan bağımlılıklarını incele.
4. En küçük patch'i hazırla; mevcut kampanya state'ini ve RPC sözleşmelerini koru.
5. Sürüm değişiyorsa `config.js` cache anahtarını, `PROJECT_STATE.md`, `CHANGELOG.md` ve uygulama içi sürüm notlarını birlikte güncelle.

## Commit ve sürüm standardı

Commit biçimi:

```text
type(dnd): kısa ve somut açıklama
```

Türler: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`.

Örnekler:

```text
feat(dnd): add cleric domain selection
fix(dnd): preserve prepared spells on save
docs(dnd): refresh project state and module index
```

- Hotfix: mevcut davranışı düzeltir, veri modelini değiştirmez.
- Build: dağıtılan dosya setindeki her değişiklikte artar.
- Patch: hata düzeltmesi ve küçük iyileştirmelerde artar; tek basamakla sınırlı değildir (`3.2.9` → `3.2.10`).
- Minor: birbiriyle ilişkili, anlamlı bir kullanıcı özelliği paketi tamamlandığında artar; patch'in 10 olması bunu zorunlu kılmaz.
- Major: uygulamanın ana deneyimi veya mimari sınırı belirgin biçimde değiştiğinde artar.
- Eski commit geçmişi yeniden yazılmaz; ayrıntılı geçmiş [`CHANGELOG.md`](CHANGELOG.md) içinde korunur.

## Kaynak ve lisans notları

- SRD içeriği için [`SRD-5.1-ATTRIBUTION.md`](SRD-5.1-ATTRIBUTION.md)
- v64 içindeki SRD uyumlu yaratık/boss özetleri 2014 SRD 5.1 temel alınarak Türkçe ve oyun içi kısa referans biçiminde yeniden yazılmıştır; `Özgün Kadim Masa bossu` işaretli kayıtlar homebrew içeriğidir.
- Tanrı kaynakları için [`DEITY-SOURCES.md`](DEITY-SOURCES.md)
- v53 kural kaynakları için [`v53-rules-sources.md`](v53-rules-sources.md)

Bu depo içindeki homebrew içerikler resmî D&D kuralı olarak değerlendirilmemelidir.

## Geliştirme testleri

`npm ci` ardından `npm test` çalıştırılır. SQL testleri PGlite ile izole bellekteki PostgreSQL’de çalışır; gerçek hesap veya kampanyaya bağlanmaz. Tarayıcı denemesi için `npm run dev` yalnız sentetik test masasını açar. Üretimde Node/PGlite gerekmez; site statik kalır.
