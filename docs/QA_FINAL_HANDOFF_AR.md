# دكان ERP — تقرير QA النهائي وتسليم حزمة النشر

تاريخ الفحص: 15 ديسمبر 2026
الحزمة: Dukkan ERP 1.0.8 — deployment/QA patch
بيئة الفحص: Node.js 22.16.0، TypeScript 5.8.3

## ملخص الاختبارات المنفذة في بيئة المراجعة

| الاختبار | النتيجة | معنى النتيجة |
|---|---:|---|
| Node.js / PWA / ERP | 36/36 PASS | اختبارات الوحدة والتكامل المحلية في مجموعة الجذر |
| منطق API والمحاسبة وتسلسل المزامنة | 13/13 PASS | اختبارات منطقية خفيفة، وليست اختبار PostgreSQL فعلي |
| TypeScript typecheck | PASS | `tsc --noEmit` باستخدام TypeScript 5.8.3 |
| TypeScript build | PASS | `tsc -p tsconfig.json` |
| Source release integrity | PASS | ملفات المصدر المطلوبة موجودة؛ 3 ملفات تُولّد أثناء البناء |
| PWA runtime smoke | PASS | تشغيل الخادم محليًا؛ `/health` و`/` و`/manifest.json` أعادت نجاحًا |
| Compose YAML parsing | PASS | تم تحليل ملفات Compose كـYAML وفحص عدم نشر API/PostgreSQL على منافذ عامة؛ لم يتم تشغيل Docker Compose |
| Production stack preflight unit tests | PASS | اختبار قواعد المتغيرات دون استخدام أسرار حقيقية |
| WhatsApp adapter mock tests | PASS | محاكاة رد Meta والتحقق من الحالة؛ دون اتصال بحساب Meta حقيقي |

**الإجمالي: 49 اختبارًا ناجحًا** (36 مجموعة الجذر + 13 اختبار منطق API). هذا لا يعني أن كل مكونات المنظومة اجتازت اختبار إنتاج حي.

## ملفات تحسين أُضيفت

- `docker-compose.full-stack.production.yml`: مكونات الويب وNestJS API وPostgreSQL وmigrations والنسخ الاحتياطي وCaddy.
- `Caddyfile.full-stack`: توجيه `/api/v1/*` إلى API، وتوجيه الواجهة وWhatsApp Webhooks إلى خادم PWA، مع HTTPS headers.
- `.env.full-stack.production.example`: قالب إعداد لا يحتوي أسرارًا حقيقية.
- `scripts/production-stack-preflight.mjs`: فحص النطاق وقوة الأسرار واكتمال إعداد WhatsApp قبل النشر.
- `scripts/check-whatsapp-live.mjs`: اتصال فعلي بـMeta Graph للتحقق من صلاحية الوصول ورقم الهاتف وحالة الرقم `CONNECTED` بعد إدخال بيانات الحساب على الخادم.
- `scripts/post-deploy-smoke.mjs`: فحص HTTPS وجاهزية واجهة الويب وAPI بعد النشر.
- `apps/api/Dockerfile`: build/runtime stages، وتثبيت إنتاجي من lockfile يتم توليده في مرحلة build، وتشغيل non-root وhealthcheck.
- `apps/api/.dockerignore` وتحديث `.gitignore`/`.dockerignore` لمنع تضمين ملفات الأسرار والبيانات في البناء.
- `test/production-stack.test.js`: اختبارات بوابة إعداد الإنتاج، ومحاكاة Meta، وفصل المنافذ الداخلية.
- `docs/DEPLOY_FULL_STACK_AR.md`: خطوات النشر والنسخ والاستعادة وحدود التكاملات.

## ما لا يزال غير قابل لوضع PASS عليه

1. **Android APK:** لم يُبنَ؛ Flutter/Dart وAndroid SDK/Gradle غير مثبتة في بيئة المراجعة. لا يوجد APK مرفق. يوجد workflow على GitHub Actions يبني APK debug بعد تشغيله في مستودعك.
2. **بناء NestJS API:** لم يُنفّذ `npm install` ثم `npm run build` داخل `apps/api`؛ لذلك لا أزعم نجاح بناء التطبيق نفسه. اختبارات `test:api` هي اختبارات منطقية خفيفة ولا تستورد خادم NestJS كاملًا.
3. **PostgreSQL runtime:** لم يتم تشغيل Docker أو PostgreSQL، ولم تُطبق migrations فعليًا ولم يعمل سيناريو جهازين على قاعدة فعلية.
4. **الخادم العام:** لم يُقدم VPS أو DNS أو صلاحية نشر، كما أن SSH/Docker غير متاحين في بيئة المراجعة. ملفات النشر موجودة، لكن لم يحدث نشر عام أو تحقق DNS/TLS.
5. **WhatsApp الحقيقي:** لا توجد قيم Meta السرية أو Phone Number ID في البيئة. الاختبارات الحالية محاكاة ولا تثبت وصول رسالة أو webhook من حساب حقيقي. فحص `check-whatsapp-live.mjs` مخصص للاتصال الحقيقي بعد وضع الأسرار على الخادم، ولا يرسل رسالة.
6. **ETA:** لا يوجد توقيع eSeal أو تحويل مستندات متوافق ومختبر أو إرسال/استعلام/معالجة إشعارات مكتملة. الموجود queue وحالة فقط، و`submissionEnabled` تظل false. لا تستخدم البرنامج لإصدار مستند ضريبي إلكتروني على أنه معتمد.
7. **قبول الأجهزة:** لم يتم اختبار هاتف Android فعلي أو طابعة أو ماسح باركود أو ميزان.
8. **الاستعادة:** خدمة backup معرفة في Compose، لكن لم يتم تشغيلها على خادم أو تنفيذ restore drill.

## فصل التخزين — مهم قبل ترحيل العملاء

- PWA الحالية وخدمة WhatsApp تعتمد مخزن JSON مستقلًا داخل volume `dukkan-json-data`.
- Flutter الجديد يستخدم NestJS API وقاعدة PostgreSQL داخل volume `dukkan-postgres`.
- نشر المكونين على النطاق نفسه لا يدمج البيانات ولا يرحّلها. يلزم تحويل بيانات ومصالحة أرصدة واختبار قبول قبل اعتبارهما نظامًا موحدًا.

## التقييم الحالي

- جودة المصدر والمسارات التي أمكن اختبارها: نتائج محلية جيدة.
- جاهزية ملفات النشر: scaffold موجود ومفحوص بنيويًا، لا يعني نجاح نشر حي.
- الجاهزية الكاملة للتوزيع التجاري: غير مثبتة.
- لا أمنح المنتج 9/10 أو 10/10 في وضعه الحالي؛ لا توجد أدلة بناء APK، PostgreSQL حي، خادم عام، Meta live، أو ETA قبول رسمي.

## ما يلزم لإغلاق آخر البوابات

- مستودع GitHub مملوك للمالك لتشغيل `Platform verification` والحصول على APK debug artifact، ثم إعداد signing release بمفتاح يملكه المالك.
- VPS/DNS وصلاحية نشر آمنة لتشغيل Compose واختبار TLS/health والنسخ والاستعادة. لا ترسل مفتاح SSH الخاص أو كلمات المرور في المحادثة.
- بيانات تكامل Meta تحفظ على الخادم فقط، ثم فحص `scripts/check-whatsapp-live.mjs` واختبار إرسال واستقبال بموافقة المستخدم النهائي.
- تسجيل ETA للنظام والممول، eSeal، تحديد نوع الفاتورة/الإيصال، ثم تنفيذ adapter وفق SDK الرسمي واختبارات PreProd والقبول.
- هاتفان حقيقيان والأجهزة الطرفية المطلوبة لاختبار offline/online والمخزون والطباعة.

## مراجع رسمية للتكاملات

- ETA getting started: https://sdk.invoicing.eta.gov.eg/start/
- ETA eReceipt API: https://sdk.invoicing.eta.gov.eg/ereceiptapi/
- ETA Integration Toolkit: https://sdk.invoicing.eta.gov.eg/toolkit/home/
- Meta WhatsApp Business Platform: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/
