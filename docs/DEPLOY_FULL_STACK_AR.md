# نشر دكان — واجهة + API + PostgreSQL + HTTPS

## حقيقة معمارية مهمة

الحزمة تحتوي مسارين مختلفين حاليًا:

1. واجهة PWA القديمة وخدماتها (ومنها Webhook/WhatsApp) تحفظ بياناتها التشغيلية في ملف JSON داخل volume مستقل.
2. تطبيق Flutter الجديد يتصل بـ NestJS API، والـ API يحفظ بيانات المنصة الجديدة في PostgreSQL.

النشر المشترك على نفس النطاق لا يدمج قاعدة البياناتين ولا ينقل بيانات JSON تلقائيًا إلى PostgreSQL. لا تخلط أرصدة المسارين، ولا تستخدمهما معًا كنظام واحد للعمليات المالية قبل مشروع ترحيل ومصالحة بيانات واختبار قبول.

## المتطلبات على خادم Linux

- VPS أو خادم مخصص تملكه، مع صلاحية إدارة النظام.
- Docker Engine و Docker Compose plugin.
- نطاق DNS A/AAAA يشير إلى عنوان الخادم.
- السماح بمنافذ TCP 80 و443، وUDP 443 اختياريًا لـ HTTP/3.
- مساحة تخزين دائمة منفصلة/خارجية للنسخ الاحتياطية.
- Node.js 22 لتشغيل أدوات الفحص على الخادم أو محطة الإدارة.

## إعداد الأسرار

```bash
cp .env.full-stack.production.example .env.production
openssl rand -hex 32   # ضع الناتج في POSTGRES_PASSWORD
openssl rand -hex 32   # ضع الناتج في OFFLINE_GRANT_SECRET
openssl rand -hex 32   # ضع الناتج في SETUP_TOKEN
```

ضع اسم النطاق الحقيقي بدل `erp.example.com`. لا ترفع `.env.production` أو أي token/certificate/private key إلى Git أو المحادثات.

قبل النشر:

```bash
node scripts/production-stack-preflight.mjs .env.production
```

لو واتساب مطلوب من أول يوم، أكمل قيم Meta الخمس ثم شغّل:

```bash
node scripts/production-stack-preflight.mjs .env.production --require-whatsapp
```

## تشغيل المنظومة

بعد التأكد أن DNS يشير إلى الخادم وأن Docker يعمل:

```bash
docker compose --env-file .env.production -f docker-compose.full-stack.production.yml config

docker compose --env-file .env.production -f docker-compose.full-stack.production.yml up --build -d

docker compose --env-file .env.production -f docker-compose.full-stack.production.yml ps
```

Caddy يطلب شهادة TLS تلقائيًا بعد وصول النطاق للخادم وفتح 80/443. الـ API وPostgreSQL لا يعرّضان منافذ عامة؛ يمران عبر Caddy أو الشبكة الخاصة فقط. افحص الجاهزية العامة بعد النشر:

```bash
set -a
. ./.env.production
set +a
node scripts/post-deploy-smoke.mjs
node scripts/check-whatsapp-live.mjs
```

فحص WhatsApp يتأكد من الوصول إلى Meta Graph API ومن تطابق Phone Number ID، لكنه لا يرسل رسالة. اختبر Webhook/رسالة واردة ورسالة صادرة باستخدام هاتف موافق وقالب معتمد عند اللزوم، واحترم موافقة العميل وسياسات Meta.

## PostgreSQL والنسخ الاحتياطي

الخدمة `migrate` تطبق ملفات SQL عند بدء الإصدار. `api` لا يبدأ قبل جاهزية قاعدة البيانات والـ migrations. خدمة `backup` تحفظ نسخة يومية تحت `./backups` مع احتفاظ افتراضي 30 يومًا.

هذا لا يساوي قبول الاستعادة: يجب نسخ backup خارج الخادم (object storage/نسخة مشفرة لدى العميل) وتنفيذ restore drill على قاعدة منفصلة ثم مقارنة أعداد السجلات والأرصدة.

## Android / Flutter

مصدر Flutter موجود لكن بناء APK يحتاج Flutter SDK وAndroid SDK وAndroid build tools. الـ workflow `Platform verification` يبني APK debug كـ artifact بعد تشغيله على GitHub Actions؛ يجب رفع المشروع إلى مستودع GitHub يملكه المستخدم وتشغيل workflow. debug APK مناسب لتجربة داخلية فقط. لتوزيع تجاري، أعد إعداد توقيع release/AAB بمفتاح يملكه مالك المنتج، ولا تضع keystore أو كلمات مروره في المستودع.

من دون تشغيل workflow أو جهاز Android فعلي لا يمكن وضع علامة نجاح لبناء APK أو قبول الجهاز.

## ETA — مصلحة الضرائب المصرية

في هذا الإصدار توجد queue وحقول إعداد فقط. لا يوجد بعد محرك موثوق لتكوين مستندات ETA بحسب type/version النشط، ولا توقيع eSeal، ولا إرسال/استعلام/معالجة إشعارات مكتملة. لذلك لا تفعّل إصدار مستند ضريبي إلكتروني من دكان، ولا تصف النظام بأنه معتمد من ETA.

يستلزم الإنجاز تسجيل الممول والنظام، بيانات اعتماد API، شهادة eSeal/وسيلة توقيع آمنة، تحديد ما إذا كان المطلوب eInvoice أو eReceipt أو كليهما، أكواد وتصنيفات السلع ومراجعة محاسب، تطوير ومطابقة payload وفق وثائق ETA الحالية، PreProd، ثم قبول رسمي. هذه متطلبات طرف ثالث وليست أسرارًا ينبغي إرسالها في المحادثة.

## ما الذي يثبته هذا النشر؟

- نجاح `docker compose config` وبدء الحاويات يثبت صحة صياغة الـ stack فقط.
- `/health` يثبت استجابة PWA، و`/api/v1/health` يثبت جاهزية NestJS واتصاله بـ PostgreSQL.
- `check-whatsapp-live.mjs` يثبت المصادقة/الوصول إلى رقم Meta، لا إرسال الرسائل ولا Webhook.
- نجاح migrations لا يثبت صحة الأرصدة أو ملاءمة النظام للمحاسبة.
- لا توجد نتيجة اختبار ETA أو APK في البيئة الحالية. لا تمنح المنتج 9/10 أو 10/10 قبل نتائج CI، واختبار الهاتف الفعلي، واختبار التكاملات الرسمية، والاستعادة.
