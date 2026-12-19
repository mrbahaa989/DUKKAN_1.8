# Dukkan ERP

> **تشغيل سريع على الهاتف:** راجع [دليل التشغيل العربي](docs/QUICK_START_AR.md). يمكن تشغيل نسخة الويب على هاتف Android عبر Termux، أو فتحها من الهاتف عبر شبكة Wi‑Fi بعد تشغيل الخادم على كمبيوتر.


منظومة ERP عربية للمحلات والشركات. يحتوي المستودع على النظام القديم العامل ببيانات JSON، وبجواره منصة جديدة متعددة الأجهزة مبنية على NestJS + PostgreSQL وFlutter + Drift/SQLite.

> **مهم:** النظام القديم يمكن اختباره بأوامر Node أدناه. أما المنصة الجديدة فهي مرحلة انتقالية متقدمة، ولا تُعد إصدارًا تجاريًا معتمدًا قبل نجاح بناء API وFlutter واختبارات PostgreSQL والأجهزة الفعلية، واعتماد المحاسب، واستكمال ربط ETA الرسمي.


## الإصدار 1.8.0

تقوية النسخة المحلية: قاعدة SQLite بترحيل تلقائي، أمان أشد (CSP، حماية CSRF وSSRF، إنهاء كل الجلسات)، شاشات صالة وطاولات ومطبخ (KDS) للمطاعم مع دور «ويتر» و«مطبخ»، واختبار Docker في CI. التفاصيل في [ملاحظات الإصدار](docs/RELEASE_NOTES_1.8.0_AR.md) و[الأمان](docs/SECURITY_AR.md) و[تشغيل المطعم](docs/RESTAURANT_OPERATIONS_AR.md).

## حزمة التطوير 1.0.8

راجع [دليل تجهيز التوزيع التجاري بالعربية](docs/COMMERCIAL_RELEASE_AR.md) قبل تسليم أي نسخة لعميل. أُضيف ملف `docker-compose.production.yml` للنشر المنفصل لكل عميل خلف Caddy/HTTPS، وملف `.env.production.example` وفحص `npm run preflight:production`. **لا تشغّل عدة عملاء على نفس مجلد البيانات**؛ النسخة المحلية الحالية ليست SaaS متعدد المستأجرين. كما أن هذا المصدر ليس APK جاهزًا، وربط ETA واعتماد المحاسبة واختبار الأجهزة لا يزال مطلوبًا قبل وصف النظام بأنه إنتاجي شامل.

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

- لم يتم في بيئة التطوير الحالية تشغيل PostgreSQL أو Docker أو Flutter/Dart؛ لذا لا توجد نتيجة محلية ناجحة لترحيل قاعدة حقيقية أو APK/Web build أو اختبار أجهزة فعلية.
- اختبار CI لجهازين يحاكي outbox ثم reconnect عبر API/PostgreSQL، ولا يغني عن اختبار هاتفين فعليين مع فقد الشبكة والطابعات والباركود والميزان.
- معدّل الضريبة الافتراضي إعداد على مستوى الشركة وليس محرك تصنيف ضريبي لكل صنف/حالة. يجب ألا يُستخدم كبديل عن تحديد المعاملة الضريبية لكل سلعة والخدمات والإعفاءات وفق ملف الممول.
- ETA: توجد قائمة انتظار وتخزين ملف الممول وأكواد الأصناف، لكن لا يوجد توقيع eSeal آلي أو إرسال/استعلام/إشعارات ETA مفعّلة. الربط يحتاج اعتماد النظام وبيانات النظام وشهادة الختم الفعلية ومطابقة إصدار المستند الحالي واختبارات القبول الرسمية.
- لم يتم استيراد جميع بيانات النظام القديم وترصيدها ومطابقتها على PostgreSQL؛ يلزم مشروع تحويل ومصالحة بيانات قبل التبديل.
- اختبار النسخ والاستعادة على خادم وقاعدة إنتاجية لم يُنفذ بعد. اجعل النسخ في وحدة/تخزين منفصل خارج خادم قاعدة البيانات وجرّب الاستعادة دوريًا.
- أجهزة الميزان والطابعات وقارئ الباركود تتطلب تحديد الموديل والبروتوكول واختبارًا ماديًا.

لا تستخدم المنصة الجديدة في معاملات حقيقية قبل اجتياز قائمة الإصدار ومراجعة المحاسب وإتمام اختبار قبول ETA والأجهزة.


## Mobile PWA (Android / iPhone)

The responsive POS can be installed from Chrome/Edge using **Install app** or **Add to Home screen**. On Android, run the server locally in Termux and open `http://127.0.0.1:3000`; the PWA shell is cached for faster launch, while all `/api/*` and `/hooks/*` requests always go to the live server and are never served from cache. This is an installable web app, not a signed native APK. See `docs/QUICK_START_AR.md`.
