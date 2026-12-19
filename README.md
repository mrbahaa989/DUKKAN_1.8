# Dukkan ERP

## دليل التشغيل الفعلي والمميزات الكامل

هذا الدليل هو مرجع التشغيل والإدارة للمشروع الحالي. المصدر يحتوي منظومتين يجب عدم دمجهما بصمت:

1. **PWA المحلي القديم العامل:** واجهة POS ومخزون وبيع ومرتجعات وتجارة إلكترونية واتساب ومحافظة على بياناته في SQLite/JSON داخل مجلد `DATA_DIR`.
2. **منصة Flutter/PostgreSQL المتقدمة:** تطبيق POS RTL وoffline-first مع NestJS وPostgreSQL وDrift، تدعم الفروع والأجهزة والأحداث المتتابعة والمصالحة والمخزون المحاسبي.

لا تستخدم PWA وFlutter لنفس النشاط في وقت واحد وتدخل الفواتير على كل منهما من دون ترحيل ومصالحة. عند الانتقال للإنتاج، اختر منصة المصدر المعتمدة، نفّذ backup كامل، شغّل الترحيل التجريبي، راجع النتائج، ثم ابدأ فترة تشغيل موازية.

### ماذا يفعل المشروع

- إعداد النشاط ونوعه والحجم ووحدات البيع والأقسام.
- إدارة المنتجات وBarcode وSKU فريد وسعر التكلفة والبيع والحد الأدنى والمخزون.
- إدارة الفروع والمخازن والأجهزة والموظفين والأدوار والصلاحيات.
- البيع نقدًا وبطاقة وبنك وآجل، الخصم والضريبة، وطباعة الفاتورة المتاحة بالمتصفح والطابعات المدعومة.
- المشتريات والمرتجعات وإدخال رصيد أول المدة والتسويات وحركات المخزون.
- العملاء والموردين والحد الائتماني والحسابات والقيود وميزان المراجعة.
- مخزون منفصل لكل فرع وتحديث متوسط التكلفة وقائمة تنبيهات النقص.
- POS يعمل دون إنترنت ثم يرسل outbox بترتيب متتابع لمنع تكرار الأحداث.
- مزامنة catalog وpull وpush بين أجهزة Flutter وPostgreSQL، ووقف العمليات التالية عند وجود مراجعة مرفوضة.
- مصالحة الجرد المحاسبي للمخزون مقابل حساب المخزون وقفل أو وسم عدم تهيئة الرصيد.
- تكامل ميزان TCP خام إضافةً إلى الإدخال اليدوي؛ وحدات kg وgram ورفض الوزن غير المستقر للأصناف الموزونة.
- نسخ PostgreSQL احتياطيًا مع checksum واستعادة إلى قاعدة منفصلة واختبار smoke داخل CI.
- متجر منتجات PWA واتساب وواجهة رسائل وقوالب الإرسال بعد إعداد Meta وHTTPS.
- دعم المطاعم للطاولات والمطبخ والوصفات وقائمة الكاشير والويتر والخدمات الخلفية؛ بعضها ما زال يحتاج قبولًا ميدانيًا قبل الاعتماد التجاري.
- إصدار APK Debug وRelease/AAB عبر GitHub Actions وبناء Flutter Web.

### معمارية العمل الفعلية

```text
المتصفح PWA / تطبيق Flutter
            |
            | HTTPS / Local network
            v
NestJS API (جلسات وصلاحيات وأحداث ومشتريات ومبيعات)
            |
            v
PostgreSQL (الشركة والفروع والأجهزة والمخزون والمحاسبة وSync)

النسخة PWA المحلية: DUKKAN_STORAGE=sqlite/json -> DUKKAN DATA_DIR
Flutter offline: Drift/SQLite -> outbox/inbox -> API
PostgreSQL backup: pg_dump custom -> checksum -> pg_restore
GitHub Actions: migrations -> API smoke -> backup restore -> Flutter tests/build
```

PostgreSQL هو المصدر المعتمد لمنصة Flutter الجديدة. ملف PWA SQLite/JSON مستقل ولا يُدمج تلقائيًا.

### حالة التنفيذ والاختبار الموثقة في المشروع

- تم استخراج المشروع إلى الجذر وإصلاح CI وDrift وNestJS وترتيب ترحيلات PostgreSQL.
- تمت إضافة كود SKU فريد وإمكان توليد كود للأصناف القديمة والـimport.
- تتم مزامنة Flutter تلقائيًا عند الفتح والعودة واتصال الإنترنت وإضافة عملية جديدة، مع زر يدوي ومراجعة رفض.
- تم إضافة ترحيل أصناف PWA ورصيد أول مدة إلى PostgreSQL في وضع dry-run وcommitted.
- تم تشغيل نسخ PostgreSQL واختباره وإنشاء dump وchecksum وpg_restore إلى قاعدة اختبار داخل CI.
- تم إضافة ميزان TCP وقراءة KG/GRAM ورفض الوزن غير المستقر للأصناف الموزونة.
- تم إضافة مصالحة المدين والدائن والمخزون، حد reorder ومستوى min_stock.
- تم إضافة retry/backoff لمزامنة Dio وحماية outbox وتسلسل الأحداث.
- GitHub run الناجح الأخير لبنية الميزات الموسعة: `50474519237`.
- يعمل workflow لبناء Debug APK وRelease APK/AAB وFlutter Web؛ Release يبقى unsigned حتى ضبط أسرار التوقيع الأربعة.

### المتطلبات قبل التثبيت الفعلي

- كمبيوتر أو VPS Linux، Linux kernel حديث، وDocker Engine 24 أو أحدث مع Docker Compose plugin.
- DNS نطاق حقيقي يشير للخادم وفتح المنافذ 80 و443 فقط للعالم الخارجي.
- Node.js 22.5 أو أحدث للإدارة والفحص المحلي.
- Flutter Stable وAndroid SDK لبناء الجهاز محليًا؛ عند البناء عبر GitHub لا يلزم Flutter على جهاز الإدارة.
- حساب مالك يستحوذ على المفاتيح والخوادم، مع محاسب مراجِع وحسابات ضريبية عند ربط المبيعات والضريبة.
- بيانات النشاط: اسم الشركة، رمز الفرع، العملة، الموظفون، الأصناف، الأرصدة الافتتاحية، والتوازن الافتتاحي المحاسبي.
- موديلات ميزان/طابعة/باركود فعلي وبروتوكولات خاصة بكل موديل.

لا تنشر عنوان قاعدة PostgreSQL أو الأسرار أو مفاتيح الواجهات في Git أو المحادثات.

### التشغيل المحلي السريع للـPWA

```bash
npm ci
npm run verify:local
npm start
```

افتح `http://localhost:3000`. متغيرات التشغيل الأساسية:

```env
PORT=3000
DATA_DIR=./data
DUKKAN_STORAGE=sqlite
SETUP_TOKEN=
DEMO_MODE=false
OFFLINE_GRANT_SECRET=<32-characters-or-more>
```

في أول تشغيل، أنشئ مالكًا وكلمة مرور قوية، واختر نوع النشاط وحجم المحل ووحدات البيع، ثم أدخل الأصناف والحد الأدنى والمخزون الافتتاحي قبل المبيعات.

### تشغيل المشروع كويب من المصدر

يوجد نوعان للويب ويجب تشغيلهما حسب هدف الاختبار:

#### واجهة PWA وPOS المحلية

هذه واجهة Node الأصلية وتعمل كويب/PWA وتخزن بياناتها في SQLite أو JSON المحلي:

```bash
cd /مسار/DUKKAN_1.8
npm ci
npm run verify:local
npm start
```

افتح:

```text
http://localhost:3000
```

في Chrome على الهاتف افتح الشبكة المحلية للكمبيوتر:

```text
http://عنوان-IP-الكمبيوتر:3000
```

للتثبيت كتطبيق PWA استخدم `localhost` أو موقع HTTPS فقط. لا يعتمد التثبيت على عنوان HTTP عام غير آمن. بعد تشغيل الواجهة يمكنك فتح `/store` للمتجر العام و`/inbox` لصندوق WhatsApp حسب إعدادات الخادم.

#### Flutter Web على PostgreSQL

تعمل واجهة Flutter كويب وتحتاج NestJS وPostgreSQL:

```bash
docker compose -f docker-compose.platform.yml up --build -d

cd apps/mobile
flutter pub get
dart run build_runner build --delete-conflicting-outputs
flutter build web --release
python3 -m http.server 8080 --directory build/web
```

افتح `http://localhost:8080`. Flutter Web يحتاج `flutter_bootstrap.js` وملفات Drift وSQLite WASM مع نفس الدليل ولا يجب رفع مجلد build بدون محتواه الكامل.

رابط API داخل التطبيق يجب أن يكون HTTPS في الإنتاج، ويجب أن يطابق CORS وخادم NestJS. لا تدخل بيانات live في Flutter Web قبل إعداد PostgreSQL والشركة والفرع والجهاز والمالك.

### تشغيل كل المنظومة عبر Docker وHTTPS

النشر الكامل يشغل PWA وAPI وPostgreSQL وCaddy والنسخ الآلية:

```bash
cp .env.full-stack.production.example .env.production
# عيّن POSTGRES_PASSWORD وOFFLINE_GRANT_SECRET وSETUP_TOKEN وDUKKAN_DOMAIN
node scripts/production-stack-preflight.mjs .env.production

docker compose --env-file .env.production \
  -f docker-compose.full-stack.production.yml config

docker compose --env-file .env.production \
  -f docker-compose.full-stack.production.yml up --build -d

docker compose --env-file .env.production \
  -f docker-compose.full-stack.production.yml ps
```

بعد وصول DNS وTLS افتح:

```text
https://اسم-النطاق/
https://اسم-النطاق/store
https://اسم-النطاق/api/v1/health
```

لا تنشر المنفذين `3000` و`3100` مباشرة للعامة؛ يستخدمهما Caddy عبر شبكة Docker الخاصة.

### نشر المنصة الكاملة عبر Docker وHTTPS

```bash
cp .env.full-stack.production.example .env.production
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 32
# عيّن POSTGRES_PASSWORD وOFFLINE_GRANT_SECRET وSETUP_TOKEN بالقيم الناتجة

node scripts/production-stack-preflight.mjs .env.production
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml config
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml up --build -d
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml ps
```

افتح HTTPS للنطاق، تحقق من health:

```bash
curl -f https://erp.example.com/health
curl -f https://erp.example.com/api/v1/health
```

لا تعرض PostgreSQL والمفاتيح مباشرة على الإنترنت. افتح فقط المنافذ 80 و443 على Caddy.

### إنشاء الشركة والفرع والمالك وجهاز البيع

بعد نجاح migrations والـAPI:

```bash
cd apps/api
export DATABASE_URL='postgresql://...'
TENANT_NAME='اسم الشركة' BRANCH_NAME='الفرع الرئيسي' BRANCH_CODE='MAIN' \
CURRENCY='EGP' TENANT_TAX_RATE='14' node scripts/bootstrap-tenant.mjs
```

احفظ `tenantId` و`branchId` الناتجين، ثم أنشئ المالك:

```bash
TENANT_ID='<tenant-id>' OWNER_USERNAME='owner' \
OWNER_PASSWORD='<password-12-chars-minimum>' OWNER_NAME='مالك الشركة' \
node scripts/bootstrap-owner.mjs
```

من تطبيق Flutter، سجل الدخول، افتح إعدادات الجهاز، واختر الفرع وسجّل اسم الجهاز. يمنح الخادم رمز جهاز منفصل ويخزن Flutter الرمز محليًا في secure storage. لا يعاد إظهاره؛ عند فقده يجب إلغاء الجهاز وإعادة تسجيله.

### تسلسل المبيعات والمزامنة

عند عمل بيع أو شراء أو مرتجع:

1. يتحقق التطبيق من الرصيد والضرر المالي والمدفوع والخصم المحليًا.
2. يُحفظ الحدث في outbox أو قاعدة Drift المحلية ولا يُحذف عند انقطاع الشبكة.
3. عند فتح التطبيق أو العودة إليه أو استعادة الاتصال أو وجود outbox جديد، تحاول المزامنة تلقائيًا.
4. يدفع Push الأحداث بترتيب الجهاز ومعرّف event فريد ومنع التكرار.
5. يرفض الخادم تسلسلًا غير متصل أو grant ملغيًا أو مخزونًا غير كافٍ ويضع السبب في المراجعة.
6. لا ترسل دفعات لاحقة إذا وُجد event مرفوض حتى معالجة السبب.
7. يسحب Pull أحداث الفرع ويحدّث الكتالوج وأرصدة الفرع من Snapshot المعتمد.

### إعداد ميزان إلكتروني فعلي

الموديل الحالي يدعم الميزان عبر TCP/IP في تطبيق Flutter ويقرأ النص الخام المرسل من الجهاز. خطوات الاختبار:

1. وصل الميزان والهاتف بنفس شبكة LAN، ثبّت عنوان IP ثابتًا للميزان، وافتح المنفذ المحدد من الموديل.
2. ثبت نموذج خاملة معروف؛ مثال مضبوط: `ST,GS,+1.234 kg`.
3. افتح بيع Flutter واضغط إعداد الميزان، أدخل IP والمنفذ.
4. اضغط قراءة الميزان وتأكد من أن الحالة مستقرة والوزن بالكيلو.
5. اختر صنفًا وحدته `كيلو` أو `جرام`؛ يضاف الوزن مقبولًا فقط عند حالة مستقرة.
6. لا يعتبر إدخال مانيوال أو الميزان المقبول بديلاً عن اختبار الموديل الفعلي أو معايرة الوزن.

نصوص الوزن المدعومة أوليًا:

- `ST,GS,+1.234 kg`
- `1.234 KG`
- `ST 1250 g`
- استقرار مرفوض إذا ظهرت كلمات `UNSTABLE`, `MOTION`, `US`, أو `~`.

مع الموديلات التسلسلية أو RS-232 أو USB أو BLE تحتاج طبقة منفذ خاصة بالموديل ولا يوجد بروتوكول موحد لكل الموازين.

### المصالحة المحاسبية والمخزون

شغّل المشتريات والمبيعات والمرتجعات فقط بعد وجود حسابات المخزون والأصول والدائنين والإيراد والتكلفة والضرائب. افتح تقرير مصالحة من تطبيق Flutter ويجب أن يحقق:

- إجمالي المدين يساوي إجمالي الدائن.
- قيمة المخزون تساوي رصيد حساب المخزون لنفس الفرع.
- عدد خطوط المخزون غير المهيأة يساوي صفرًا.
- حدود إعادة الطلب لا تؤدي لبيع أكثر من المخزون المهيأ.

لا تستخدم قيم الضريبة الافتراضية كبديل عن تصنيف كل صنف ومعاملة ضريبية ومحاسب معتمد.

### تجربة المستخدم والواجهة

- شاشة دخول Flutter تعرض حالة الخادم وحقل كل بيانات الدخول بوضوح وتستخدم نصًا عربيًا موحدًا.
- واجهة POS تعطي أزرارًا واضحة للمزامنة والميزان والإعدادات، وتمنع إضافة صنف موزون دون وزن مستقر.
- حالات الصفحة الفارغة، البحث بلا نتائج، الفاتورة الفارغة، المزامنة، الخطأ والنجاح موحدة بصريًا.
- PWA يدعم RTL، وضع النهار والليل، مسار لوحة مفاتيح، أهداف لمس كبيرة، ومناطق آمنة للشاشات الحديثة.
- لا تختفي رسائل الخطأ أو الالتزامات عند ضيق الشاشة؛ النماذج تعرض الحق القريب للحقل ورسالة جماعية عند الخطأ.

### ذكاء الأعمال والتكاملات

- لوحة المؤشرات تعرض الفواتير والإيراد والمدفوع والمتبقي وهامش الربح وقيمة المخزون والأرصدة غير المهيأة.
- التنبؤ يستخدم متوسطًا متحركًا لآخر 7 أيام ويعرض الاتجاه؛ هو تقدير تشغيلي وليست ضمانًا للمبيعات.
- الأصناف بطيئة الحركة مرتبة حسب الكمية المباعة والرصيد والفترة المحددة.
- كشف الشذوذ يحدد أيام الإيراد التي تتجاوز الحد الإحصائي ولا يعتبرها احتيالًا تلقائيًا.
- حالة التكاملات تعرض هل أسرار ETA أو WhatsApp أو المتجر متاحة فقط؛ لا ترسل أسرارًا للواجهة ولا تزعم الاعتماد الرسمي.

### ترحيل PWA إلى PostgreSQL

خذ backup PWA، ثبّت نسخة قديمة، نفّذ trial dry-run على قاعدة staging، راجع التقرير، ثم نفّذ committed فقط بعد موافقة مالك النظام والمحاسب:

```bash
cd apps/api
DATABASE_URL='postgresql://...' TENANT_ID='<tenant-id>' BRANCH_ID='<branch-id>' \
PWA_BACKUP_FILE='/backup/dukkan-backup.json' DRY_RUN=true npm run pwa:import

DATABASE_URL='postgresql://...' TENANT_ID='<tenant-id>' BRANCH_ID='<branch-id>' \
PWA_BACKUP_FILE='/backup/dukkan-backup.json' npm run pwa:import
```

الترحيل الحالي ينقل:

- بيانات الأصناف الضرورية.
- رصيد أول المدة للفرع المحدد.
- إعدادات الكود والباركود والكلفة والسعر.
- Audit Log لعملية الترحيل.

لا ينقل ترحيلًا مؤتمتًا كاملًا بعد:

- المبيعات التاريخية والمرتجعات والحسابات والقيود القديمة.
- أرصدة العملاء والموردين التفصيلية.
- جلسات العمالة والتحويلات والجرد التاريخي.
- الفواتير الضريبية المعتمدة سابقًا.

هذه العناصر تحتاج مصالحة ومطابقة قيدًا بقيد قبل cutover.

### النسخ الاحتياطي والاستعادة

للنسخة PWA المحلية، توقف الخادم ثم انسخ مجلد `DATA_DIR` أو استخدم endpoint backup من حساب المالك:

```bash
POSTGRESQL: pg_dump --format=custom
PWA: backup JSON أو snapshot SQLite
```

للمنصة PostgreSQL، خدمة Docker `backup` تنشئ dump custom وملف SHA256 وتحتفظ به 30 يومًا افتراضيًا. في الاستعادة:

```bash
DATABASE_URL='postgresql://staging...' backup/restore.sh /backups/dukkan-YYYY.dump
```

لا تستعد في قاعدة الإنتاج مباشرة. تحقق أن checksum مطابق، ثم نفذ pg_restore على قاعدة staging، وشغل smoke tests، ثم عد القوائم والأرصدة، وأخيرًا اعمل cutover مع backup قبل الاستعادة.

### توقيع Android وإصدار متجر أو توزيع داخلي

للتجربة الداخلية استخدم APK Debug الذي يبنيه workflow. للتحديثات المستقبلية ثابتة، إعداد توقيع Release يحتاج أربعة أسرار GitHub:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

من GitHub Repo: Settings > Secrets and variables > Actions > New repository secret. يجب رفع ملف keystore بنظام base64 فقط كSecret، والاحتفاظ بنسخة آمنة خارج Git.

لا تفقد keystore أو كلمة مروره؛ من دون المفتاح الأصلي لن يقبل Android تحديثًا لنفس Package ID من نفس توقيع الإصدارات السابقة.

تشغيل workflow يدويًا من GitHub Actions يبني APK Debug وRelease وAAB، ويثبت المخرجات كArtifacts. رابط بناء الإصدار قد يكون غير موقّع تلقائيًا إذا لم يتم ضبط الأسرار، ولا يصلح للنشر العادي دون توقيع.

### WhatsApp وMeta

لا تضع `WHATSAPP_ACCESS_TOKEN` في Flutter أو المتصفح. جهزها على الخادم فقط:

```env
META_APP_SECRET=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_GRAPH_API_VERSION=
```

شغّل فحص Meta من الخادم، ثم أرسل اختبارًا محدودًا إلى رقم مسجل واختبر webhook وSQL/HTTP/logging. لا يثبت فحص الاعتماد إرسال Webhook حقيقيًا.

### ETA المصرية

لا تصف المشروع بأنه معتمد من مصلحة الضرائب المصرية حاليًا. تم تجهيز حقول الأصناف وقائمة ETA، لكن التوقيع eSeal والإرسال والاستعلام والإشعارات والاعتماد الرسمي لا اكتمل.

قبل الإنتاج الضريبي يلزم:

- تسجيل النشاط والنظام لدى الجهة المختصة.
- إنشاء واعتماد بيانات اعتماد API ومفاتيح eSeal.
- تحديد نوع المستندات eInvoice/eReceipt.
- مطابقة أكواد الأصناف والضرائب وإصدارات payload وSDK مع الوثائق الرسمية المفعلة.
- اختبار في بيئة التجربة، مراجعة المحاسب وتوقيع قبول رسمي.

### قائمة قبول ما قبل تشغيل العميل

افحص كل بند قبل التسليم:

- [ ] تم أخذ نسخة احتياطية كاملة واختبرت استعادتها.
- [ ] تم إنشاء الشركة والفرع والمالك والصلاحيات الفعلية.
- [ ] تم نقل الأصناف والأكواد والباركود والأرصدة الافتتاحية ومراجعتها.
- [ ] تم مطابقة ضريبة، خصم، مردود، كلفة مبيعات، وجرد فعلي مع المحاسب.
- [ ] تم تجربة بيع وشراء ومرتجع جزئي ومرتجع كامل وآجل ونقدي.
- [ ] تم فصل الإنترنت واختبار إنشاء فاتورة ثم إعادة الاتصال دون تكرار.
- [ ] تم اختبار رفض مخزون غير كافٍ وتصعيد سبب المراجعة.
- [ ] تم اختبار توقف الطابعة أو الباركود أو الميزان دون فقد الفاتورة.
- [ ] تم اختبار الموديل الفعلي للميزان والتاري والوحدات والاستقرار.
- [ ] تم تسجيل هاتفين أو جهازين على نفس الفرع واختبار تعارضهما.
- [ ] تم اختبار إيقاف موظف أو جهاز وتم رفض grant الموقوف.
- [ ] تم اختبار النسخ والاسترجاع واستعادة المستخدم والدور والأرصدة.
- [ ] تم إعداد HTTPS والسجلات والتنبيهات والمراقبة.
- [ ] تم إعداد WhatsApp/Meta فقط بعد الموافقة والاختبار الفعلي.
- [ ] تم تأجيل ETA حتى اكتمال الاعتماد والشهادة والاختبارات.
- [ ] تم توقيع عقد توفر وRPO/RTO وحماية البيانات ومسؤولية دعم الأجهزة.

### دليل تجربة جميع التحديثات الجديد

نفّذ الفحوص التالية في بيئة staging قبل الانتقال للإنتاج:

#### 1. تشغيل النسخة القديمة PWA واختبارها

```bash
npm ci
npm test
npm run typecheck
npm run build
npm start
```

- افتح `http://localhost:3000`.
- أنشئ مالكًا، وأدخل نوع النشاط والأصناف والسعر والتكلفة والحد الأدنى والرصيد الافتتاحي.
- جرّب بيعًا نقديًا، وبيعًا آجلًا، ومرتجعًا، ومشتريات، وجردًا.
- تأكد أن كود SKU يظهر ولا تقبل صنفين نفس الكود؛ اختبار الكود الحرفي حساس لحالة الأحرف، فلا يميز بين `A1` و`a1`.
- صدّر قائمة الأصناف وCSV، جرّب الاستيراد مرة ثانية، وتأكد أن الصنف الحالي يُحدَّث ولا يُنشأ مكررًا.
- أنشئ نسخة احتياطية PWA أو انسخ مجلد `DATA_DIR` بعد إيقاف الخادم.

#### 2. تشغيل API وPostgreSQL

```bash
cp .env.example .env
# اضبط POSTGRES_PASSWORD وOFFLINE_GRANT_SECRET وDATABASE_URL
docker compose -f docker-compose.platform.yml up --build -d
docker compose -f docker-compose.platform.yml ps

cd apps/api
npm ci
npm run build
npm run migration:run
npm run test:domain
npm run pwa:import
```

- افحص `/api/v1/health` ويجب أن يرجع ready عند اتصال PostgreSQL.
- أنشئ tenant وbranch وowner بالأوامر الموجودة في هذا الدليل.
- افتح `/api/v1/products` وتأكد أن الصنف يحتاج SKU ولا يقبل كودًا مكررًا.
- افتح `/api/v1/reports/dashboard`, `/forecast`, `/slow-movers`, `/anomalies`, `/reconciliation`, و`/low-stock`.
- لا يعتبر التقرير دليلاً محاسبيًا نهائيًا؛ قارن أرقام كل تقرير مع journal_lines وميزان المراجعة والمحاسب.

#### 3. تجربة Flutter offline-first

```bash
cd apps/mobile
flutter pub get
dart run build_runner build --delete-conflicting-outputs
flutter analyze
flutter test
flutter build apk --debug
flutter build apk --release
flutter build appbundle --release
flutter build web --release
```

- سجل دخول المستخدم وسجل الجهاز واختبر تنزيل الكتالوج.
- نفّذ عملية بيع ومشتريات ومرتجع وتحصيل وانتظر حفظها في outbox.
- افصل الإنترنت، نفّذ البيع، أعِد الاتصال، وتحقق من رفع الحدث مرة واحدة فقط.
- جرّب جهازين على نفس الفرع برصيد واحد؛ يجب أن يقبل الأول ويرفض الثاني بسجل مراجعة واضح.
- ضع حدثًا مرفوضًا وتأكد أن المزامنة لا ترسل حدثًا لاحقًا قبل معالجة المراجعة.
- افتح التطبيق على هاتف جديد، أعد الاتصال، وتأكد أن catalog وstock يظهران من الخادم دون تكرار الرصيد القديم.

#### 4. تجربة الميزان الإلكتروني

- وصل الميزان والهاتف أو الشبكة، وأدخل IP والمنفذ داخل شاشة إعدادات البيع.
- اختبر الوزن المستقر: `ST,GS,+1.234 kg`.
- اختبر الجرام: `ST 1250 g`.
- اختبر حالة الحركة: `US,GS,1.234 kg` وتأكد أنها لا تُقبل للصنف الموزون.
- أوقف اتصال الميزان ثم اختر صنفًا موزونًا؛ يجب أن يظهر خطأ وعدم إضافة كمية بلا وزن.
- قارن الوزن المقبول مع الميزان المعتمد؛ لا تعتمد الحزمة على بروتوكول موديل غير مختبر فعليًا.

#### 5. اختبار المصالحة والمخزون

- سجّل رصيد أول المدة، نفّذ بيعًا، بيع مرتجعًا، ومشتريات ومرتجع مشتريات.
- افتح تقرير `reconciliation` وتأكد أن:
  - journal debit يساوي credit.
  - قيمة المخزون تساوي balance حساب المخزون.
  - uninitialized stock lines يساوي صفرًا بعد إعداد الأرصدة.
- افتح low-stock وslow-movers وتحقق أن الحد والنتائج تتعلق بالفرع المصرح به.

#### 6. اختبار واجهة المستخدم والتجربة

- اختبر شاشة الدخول على هاتف RTL صغير وشاشة RTL عريضة وإدخال عنوان غير صحيح.
- اختبر البحث بلا نتائج والفاتورة الفارغة والمزامنة الناجحة والمرفوضة والانقطاع.
- تأكد أن الأزرار لا تقل عن هدف لمس مناسب وأن حالات الخطأ يمكن قراءتها بالسكرين ريدر.
- اختبر PWA من Chrome على localhost أو HTTPS، ثم اختبر التثبيت والإعادة الفتح وفتح الصفحة بعد فقد الشبكة.
- اختبر Flutter في وضع Light وZoom وLandscape وشاشة من ارتفاع 667 بكسل فأقل.

#### 7. تجربة النسخ والاستعادة

```bash
docker compose -f docker-compose.platform.yml run --rm backup
backup/restore.sh /backups/dukkan-YYYYMMDDTHHMMSSZ.dump
```

- لا تستعمل أمر restore على قاعدة الإنتاج؛ استخدم قاعدة staging أو قاعدة جديدة منفصلة.
- تحقق من SHA-256، وعدد tenants وbranches وproducts وsales وjournal lines.
- أعد تشغيل API وتحقق من `/health` ومن تسجيل دخول مالك staging.

#### 8. تشغيل GitHub CI

من GitHub Actions شغّل workflow باسم `Platform verification` يدويًا على الفرع الذي تريد اختباره.

النشر يختبر:

- NestJS build.
- migrations PostgreSQL.
- API domain tests.
- sync between two devices.
- PostgreSQL dump/checksum/restore smoke.
- Flutter analyze/tests.
- Android Debug APK.
- Android Release APK/AAB.
- Flutter Web.

لا تعتبر CI نجاحًا لحزمة عمل إنتاجية قبل اختبار Android/PWA حقيقيين والميزان والطابعة والباركود والنسخ والرجوع للبيانات.

#### 9. تجربة التوقيع والـRelease

راجع `docs/ANDROID_SIGNING_PLAY_AR.md`.

- لا تطبع كلمات أسرار keystore في terminal public أو Git.
- اربط أسرار GitHub الأربعة يدويًا.
- شغّل workflow اليدوي.
- تأكد أن package ID هو `com.dukkan.dukkan_mobile`.
- أنزل APK/AAB وتحقق من SHA-1/SHA-256 عبر Workflow أو `apksigner`.
- جرّب تثبيت AAB/APK في Internal Testing ثم ترقية الإصدار بنسخة جديدة لنفس Package ID.

**التحديثات الناجحة الأخيرة:**

- CI run للمزايا الموسعة: `50474519237`
- CI للتكاملات والذكاء الأعمال: `50476010431`
- CI لـUX: `50477360568`
- CI لتوقيع Android والPackage ID: `50478280817`

### الأوامر العامة

```bash
npm ci
npm test
npm run typecheck
npm run build
npm run verify:local

cd apps/api
npm ci
npm run build
npm run test:domain
npm run migration:run

cd ../mobile
flutter pub get
dart run build_runner build --delete-conflicting-outputs
flutter analyze
flutter test
flutter build apk --debug
flutter build apk --release
flutter build appbundle --release
flutter build web --release
```

> **تشغيل سريع على الهاتف:** راجع [دليل التشغيل العربي](docs/QUICK_START_AR.md). يمكن تشغيل نسخة الويب على هاتف Android عبر Termux، أو فتحها من الهاتف عبر شبكة Wi‑Fi بعد تشغيل الخادم على كمبيوتر.


منظومة ERP عربية للمحلات والشركات. يحتوي المستودع على النظام القديم العامل ببيانات JSON، وبجواره منصة جديدة متعددة الأجهزة مبنية على NestJS + PostgreSQL وFlutter + Drift/SQLite.

> **مهم:** النظام القديم يمكن اختباره بأوامر Node أدناه. أما المنصة الجديدة فهي مرحلة انتقالية متقدمة، ولا تُعد إصدارًا تجاريًا معتمدًا قبل نجاح بناء API وFlutter واختبارات PostgreSQL والأجهزة الفعلية، واعتماد المحاسب، واستكمال ربط ETA الرسمي.


## الإصدار 1.8.0

تقوية النسخة المحلية: قاعدة SQLite بترحيل تلقائي، أمان أشد (CSP، حماية CSRF وSSRF، إنهاء كل الجلسات)، شاشات صالة وطاولات ومطبخ (KDS) للمطاعم مع دور «ويتر» و«مطبخ»، واختبار Docker في CI. التفاصيل في [ملاحظات الإصدار](docs/RELEASE_NOTES_1.8.0_AR.md) و[الأمان](docs/SECURITY_AR.md) و[تشغيل المطعم](docs/RESTAURANT_OPERATIONS_AR.md).

## حزمة التطوير 1.0.8

راجع [دليل تجهيز التوزيع التجاري بالعربية](docs/COMMERCIAL_RELEASE_AR.md) قبل تسليم أي نسخة لعميل. أُضيف ملف `docker-compose.production.yml` للنشر المنفصل لكل عميل خلف Caddy/HTTPS، وملف `.env.production.example` وفحص `npm run preflight:production`. **لا تشغّل عدة عملاء على نفس مجلد البيانات**؛ النسخة المحلية الحالية ليست SaaS متعدد المستأجرين. GitHub CI يبني APK Debug وRelease/AAB، لكن الإصدارات Release الموقعة تحتاج secrets ومفتاحًا خاصًا لا يملكه المستودع. ربط ETA واعتماد المحاسبة واختبار الأجهزة الفعلية لا يزال مطلوبًا قبل وصف النظام بأنه إنتاجي شامل.

نشر خادم عميل واحد بعد إعداد DNS وملف `.env`:

```bash
cp .env.production.example .env
# عدّل DUKKAN_DOMAIN وSETUP_TOKEN داخل .env
npm run preflight:production
docker compose --env-file .env -f docker-compose.production.yml up --build -d
```

## اختيار نوع النشاط عند أول تشغيل

في شاشة الإعداد الأول يختار العميل نوع النشاط: محل عام، عطارة، ميني ماركت، سوبر ماركت، هايبر ماركت، جملة وتوزيع، جملة وقطاعي، مطعم أو كافيه. ويحدد حجم المحل (صغير/متوسط/كبير — محل واحد) وطرق البيع والخدمة (قطعة، وزن، حجم، جملة، قطاعي، صالة، تيك أواي، توصيل). يحفظ النظام الاختيار ويجهز أقسامًا ووحدات ابتدائية مناسبة، ويمكن تعديله لاحقًا من الإعدادات. هذه ملفات تعريف وتهيئة أولية؛ أضيف في 1.0.6 أساس API لإدارة الطاولات وقائمة الطعام والوصفات وطلبات المطعم وحالات المطبخ والتحصيل وخصم مكونات الوصفات من المخزون. هذه طبقة خلفية مختبرة وليست بعد شاشة مطاعم رسومية متكاملة؛ راجع docs/RESTAURANT_API_AR.md.

## نشر المجموعة الكاملة (PWA + API + PostgreSQL + HTTPS)

يوجد ملف `docker-compose.full-stack.production.yml` و`Caddyfile.full-stack` لتشغيل واجهة PWA وNestJS API وPostgreSQL والنسخ الاحتياطي خلف HTTPS. اقرأ `docs/DEPLOY_FULL_STACK_AR.md` بعناية: واجهة PWA القديمة تحفظ بياناتها في JSON، بينما Flutter/API تستخدم PostgreSQL؛ النشر على نفس النطاق لا يدمج قواعد البيانات ولا يرحّل الأرصدة. يلزم VPS ودومين وأسرار مملوكة لصاحب النظام قبل تشغيله.

```bash
cp .env.full-stack.production.example .env.production
# أنشئ الأسرار محليًا باستخدام openssl rand -hex 32 واضبط DUKKAN_DOMAIN
node scripts/production-stack-preflight.mjs .env.production
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml config
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml up --build -d
```

بعد نشر DNS وTLS، شغّل `node scripts/post-deploy-smoke.mjs` و`node scripts/check-whatsapp-live.mjs` بعد تحميل متغيرات البيئة. فحص WhatsApp لا يرسل رسالة. ETA غير مفعل للإرسال/التوقيع في هذا الإصدار. تفاصيل الحدود في `docs/DEPLOY_FULL_STACK_AR.md`.

## النظام المحلي الحالي

```bash
npm ci
npm test
npm run typecheck
npm run build
npm start
```

يفتح النظام المحلي على `http://localhost:3000`، ويحتفظ ببيانات التشغيل في قاعدة SQLite هي `DATA_DIR/dukkan.db` (الافتراضي `./data/dukkan.db`). لو فيه `dukkan.json` من إصدار أقدم يتم ترحيله تلقائيًا (انظر [التخزين والنسخ الاحتياطي](docs/STORAGE_AND_BACKUP_AR.md)). يتطلب Node 22.5 أو أحدث.

## المنصة الجديدة

- `apps/api/`: NestJS + TypeScript، جلسات الموظفين والصلاحيات، فروع ومخزون فرعي، مشتريات ومرتجعات، كشف حساب العملاء والموردين، تقارير، وقائمة انتظار مستندات ETA.
- `apps/mobile/`: Flutter RTL، نقطة بيع ومشتريات ومرتجعات وتسويات مخزون، إدارة موظفين وفروع وعملاء وموردين وأجهزة وأصناف، تقارير وكشوف حساب، Drift/SQLite وoutbox/inbox للمزامنة.
- لكل منتج كود SKU فريد؛ تطبيق الويب ينشئه تلقائيًا عند تركه فارغًا، وواجهة API ترفض تكراره داخل الشركة.
- تطبيق Flutter يزامن تلقائيًا عند بدء التشغيل والعودة إليه، وعودة الاتصال، وإضافة عمليات إلى outbox؛ ويظل زر المزامنة اليدوي متاحًا.
- `apps/api/migrations/`: ترحيلات PostgreSQL المتسلسلة.
- `backup/`: نسخ PostgreSQL اليومية والتحقق والاسترجاع.
- `docs/PHASE7_REPORT.md`: سجل المرحلة والقيود.
- `docs/DEVICE_ACCEPTANCE.md`: سيناريو قبول جهازين offline/reconnect.
- `docs/ETA_EGYPT.md`: متطلبات الربط المصري وما لم يُفعّل بعد.
- `docs/RESTAURANT_API_AR.md`: مسارات تشغيل المطاعم التي أضيفت في 1.0.6 وحدودها الحالية.
- `docs/PROJECT_CLOSURE_PLAN_AR.md`: قائمة إغلاق المشروع واختبارات القبول المتبقية.
- `docs/WHATSAPP_CLOUD_API_AR.md`: إعداد WhatsApp Cloud API وصندوق الرسائل.
- `docs/BACKUP_RESTORE.md`: إجراءات النسخ والاستعادة.

### تشغيل PostgreSQL وAPI والنسخ الاحتياطي

انسخ `.env.example` إلى `.env`، واضبط كلمة مرور قاعدة البيانات وسرًا عشوائيًا لا يقل عن 32 حرفًا لـ`OFFLINE_GRANT_SECRET`، ثم:

```bash
docker compose -f docker-compose.platform.yml up --build -d
```

تنتظر خدمة API نجاح فحص PostgreSQL وانتهاء خدمة الترحيلات. خدمة النسخ الاحتياطي تبدأ بعد الترحيلات، وتحفظ النسخ في `./backups` افتراضيًا مع احتفاظ افتراضي 30 يومًا.

أنشئ الشركة والفرع الأولين بعد تطبيق الترحيلات:

```bash
TENANT_NAME='اسم الشركة' BRANCH_NAME='الفرع الرئيسي' BRANCH_CODE='MAIN' CURRENCY='EGP' TENANT_TAX_RATE='0' node apps/api/scripts/bootstrap-tenant.mjs
```

ثم أنشئ حساب المالك باستخدام `DATABASE_URL`, `TENANT_ID`, `OWNER_USERNAME`, `OWNER_PASSWORD` (12 حرفًا على الأقل), `OWNER_NAME`:

```bash
node apps/api/scripts/bootstrap-owner.mjs
```

### توليد Flutter وبناء Android/Web

```bash
cd apps/mobile
flutter pub get
dart run build_runner build --delete-conflicting-outputs
flutter analyze
flutter test
flutter build apk --debug
flutter build web --release
```

ملف `lib/data/local_db.g.dart` مولّد من Drift ولا يُحفظ في Git؛ يجب توليده قبل البناء.

### ترحيل بيانات PWA إلى PostgreSQL

يجب أولًا أخذ نسخة احتياطية PWA والتحقق منها، وتنفيذ الترحيل كمرحلة تجريبية ثم مراجعة التقرير:

```bash
cd apps/api
DATABASE_URL='postgresql://...' TENANT_ID='...' BRANCH_ID='...' PWA_BACKUP_FILE='/مسار/dukkan-backup.json' DRY_RUN=true npm run pwa:import
DATABASE_URL='postgresql://...' TENANT_ID='...' BRANCH_ID='...' PWA_BACKUP_FILE='/مسار/dukkan-backup.json' npm run pwa:import
```

التشغيل المرحلي ينقل الأصناف ورصيد أول المدة للفرع المحدد فقط ويعمل Audit Log. المبيعات والحركات والجهات والحسابات التاريخية تحتاج مصالحة منفصلة؛ لا يُحذف المصدر القديم ولا تنتقل السجلات بصمت.

### توقيع APK Release

تشغيل workflow يدويًا يبني نسختي `APK` و`AAB` موقّعتين إذا كانت أسرار GitHub الأربعة موجودة: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, و`ANDROID_KEY_PASSWORD`. لا تحفظ كلمات السر أو ملف المفتاح في المستودع. احتفظ بالمفتاح خارج CI، فهو ضروري لتحديث التطبيق لاحقًا.

دليل التوقيع والنشر وGoogle Play موجود في [`docs/ANDROID_SIGNING_PLAY_AR.md`](docs/ANDROID_SIGNING_PLAY_AR.md). المفتاح الحالي ثابت للحزمة `com.dukkan.dukkan_mobile`، وSHA-256 يعرضه workflow بعد بناء توقيع Release.

### الميزان والمصالحة

تطبيق Flutter يدعم إضافة ميزان TCP بالإعدادات ثم قراءة وزن مستقر قبل إضافة أصناف وحدتها كيلو أو جرام؛ تُرفض الكميات للمنتجات الموزونة إذا كان الوزن غير مستقر. يمكن تسجيل قراءات الميزان في PostgreSQL عبر مسارات الأجهزة للمراجعة والتدقيق.

تقارير المصالحة تعرض فرق المدين والدائن، قيمة المخزون مقابل حساب المخزون، وعدد خطوط المخزون غير المهيأة. قائمة «تنبيهات المخزون» تعرض الأصناف التي وصلت حد إعادة الطلب من الفروع المصرح بها فقط.

### التحقق الآلي

يوجد workflow في `.github/workflows/platform-verification.yml` لتشغيل PostgreSQL 16 مؤقتًا، تطبيق جميع الترحيلات، بناء API، وتشغيل سيناريو تكامل جهازين افتراضيين، ثم توليد Drift وتشغيل Flutter tests وبناء Android وWeb. يحتاج رفع المستودع إلى GitHub أو تشغيل الـworkflow في بيئة CI حتى تُنفذ هذه الخطوات.

## تجهيز الحسابات والتكاملات من صاحب النشاط

راجع [قائمة المطلوب من صاحب المحل بالعربية](docs/USER_SETUP_CHECKLIST_AR.md) لمعرفة بيانات Meta وWhatsApp وETA وبيانات التشغيل التي يجب تجهيزها. بعد ضبط متغيرات الخادم شغّل `npm run check:integrations`؛ الفحص لا يطبع الأسرار ولا يثبت اعتماد الحسابات أو نجاح الاتصال.

## واتساب الرسمي

توجد الآن واجهة `/inbox` ومسارات Webhook وإرسال الرسائل النصية عبر WhatsApp Cloud API. يلزم إعداد متغيرات Meta السرية وHTTPS وWABA/رقم معتمد كما هو موضح في `docs/WHATSAPP_CLOUD_API_AR.md`؛ لا تعتبر الرسائل الحقيقية متصلة قبل نجاح اختبار Meta على رقمك.

## حدود معروفة قبل الإنتاج

- نجحت في GitHub CI ترحيلات PostgreSQL واختبار جهازين ونسخة/استعادة PostgreSQL وبناء Flutter وتحليله واختباراته وAPK/AAB/Web؛ لا تستبدل هذه النجاحات اختبار قواعد ومخزون وأجهزة فعلية لدى العميل.
- اختبار CI لجهازين يحاكي outbox ثم reconnect عبر API/PostgreSQL، ولا يغني عن اختبار هاتفين فعليين مع فقد الشبكة والطابعات والباركود والميزان.
- معدّل الضريبة الافتراضي إعداد على مستوى الشركة وليس محرك تصنيف ضريبي لكل صنف/حالة. يجب ألا يُستخدم كبديل عن تحديد المعاملة الضريبية لكل سلعة والخدمات والإعفاءات وفق ملف الممول.
- ETA: توجد قائمة انتظار وتخزين ملف الممول وأكواد الأصناف، لكن لا يوجد توقيع eSeal آلي أو إرسال/استعلام/إشعارات ETA مفعّلة. الربط يحتاج اعتماد النظام وبيانات النظام وشهادة الختم الفعلية ومطابقة إصدار المستند الحالي واختبارات القبول الرسمية.
- لم يتم استيراد جميع بيانات النظام القديم وترصيدها ومطابقتها على PostgreSQL؛ يلزم مشروع تحويل ومصالحة بيانات قبل التبديل.
- اختبار النسخ والاستعادة على خادم وقاعدة إنتاجية لم يُنفذ بعد. اجعل النسخ في وحدة/تخزين منفصل خارج خادم قاعدة البيانات وجرّب الاستعادة دوريًا.
- أجهزة الميزان والطابعات وقارئ الباركود تتطلب تحديد الموديل والبروتوكول واختبارًا ماديًا.

لا تستخدم المنصة الجديدة في معاملات حقيقية قبل اجتياز قائمة الإصدار ومراجعة المحاسب وإتمام اختبار قبول ETA والأجهزة.


## Mobile PWA (Android / iPhone)

The responsive POS can be installed from Chrome/Edge using **Install app** or **Add to Home screen**. On Android, run the server locally in Termux and open `http://127.0.0.1:3000`; the PWA shell is cached for faster launch, while all `/api/*` and `/hooks/*` requests always go to the live server and are never served from cache. This is an installable web app, not a signed native APK. See `docs/QUICK_START_AR.md`.
