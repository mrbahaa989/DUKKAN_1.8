# Dukkan API — NestJS + PostgreSQL

الـAPI يحتوي على أساس تشغيلي متكامل نسبيًا للهوية والصلاحيات، فروع ومخزون مستقل، نقطة مزامنة، عمليات البيع والمشتريات والمرتجعات والتسويات، الدفاتر المساعدة للعملاء والموردين، تقارير، وتجهيز قائمة انتظار مستندات ETA.

## المتطلبات والتشغيل

- Node.js 22
- PostgreSQL 16
- Docker Compose (اختياري للتشغيل المتكامل)
- `DATABASE_URL`
- `OFFLINE_GRANT_SECRET` بطول 32 حرفًا عشوائيًا على الأقل

من جذر المشروع: اضبط `POSTGRES_PASSWORD` و`OFFLINE_GRANT_SECRET` في `.env` ثم نفّذ:

```sh
docker compose -f docker-compose.platform.yml up --build -d
```

Health: `GET /api/v1/health`.

## تجهيز الشركة والحسابات

بعد انتهاء الترحيلات:

```sh
TENANT_NAME='اسم الشركة' BRANCH_NAME='الفرع الرئيسي' BRANCH_CODE='MAIN' CURRENCY='EGP' TENANT_TAX_RATE='0' node apps/api/scripts/bootstrap-tenant.mjs
```

ثم `bootstrap-owner.mjs` بمتغيرات `DATABASE_URL`, `TENANT_ID`, `OWNER_USERNAME`, `OWNER_PASSWORD`, `OWNER_NAME`. كلمة مرور المالك 12 حرفًا على الأقل. بعدها سجّل جهازًا عبر واجهة Flutter أو `device:enroll` script.

## الأمان والصلاحيات

- كلمات المرور مخزنة باستخدام scrypt؛ جلسات الدخول قابلة للإلغاء ومدتها 12 ساعة.
- صلاحيات المسارات تُراجع في API عبر `SessionAuthGuard` و`PermissionsGuard`، ولا يعتمد الخادم على إخفاء الأزرار في التطبيق.
- تصاريح العمل دون إنترنت موقّعة ومخزنة بصمةً في PostgreSQL ومدتها 72 ساعة؛ عند المزامنة تُفحص صلاحيات الموظف الحالية ونطاق الفرع، وتُرفض الصلاحية الملغاة.
- كل جهاز له رمز مستقل؛ يُخزن hash للرمز فقط في PostgreSQL ويمكن إيقاف الجهاز.
- التعديلات المهمة تُكتب في `audit_log`.

## نطاق الوظائف

- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET/POST/PATCH /api/v1/auth/users`.
- `GET/POST /api/v1/branches`, `GET/POST/PATCH /api/v1/products`, `POST /api/v1/inventory/opening-balances`.
- `GET/POST /api/v1/suppliers`, `GET/POST /api/v1/parties/customers`, `GET /api/v1/parties/customers/:id/ledger`, `GET /api/v1/parties/suppliers/:id/ledger`, `GET /api/v1/parties/summary`.
- `GET /api/v1/devices`, `POST /api/v1/devices/enroll`, `DELETE /api/v1/devices/:id`.
- `POST /api/v1/sync/push`, `GET /api/v1/sync/pull`, `GET /api/v1/sync/catalog`, `GET /api/v1/sync/status`.
- `GET /api/v1/reports/trial-balance`, `GET /api/v1/reports/daily-sales`, `GET /api/v1/reports/audit`.
- `GET /api/v1/integrations/eta/status`, `GET /api/v1/integrations/eta/documents`.

## المحاسبة والدفاتر المساعدة

- البيع يسجل كامل الفاتورة في مدين العميل، ثم يسجل التحصيل الفوري في سطر مستقل دائن. الرصيد المتبقي هو صافي السطرين.
- المشتريات تسجل كامل الفاتورة في دائن المورد، ثم السداد الفوري في سطر مستقل مدين.
- مرتجع البيع/الشراء يظهر كسطر مستقل في كشف العميل/المورد؛ وإذا تم رد/استلام المبلغ نقدًا يظهر سطر تسوية نقدية مستقل أيضًا، مع بقاء كل حدث مرتبطًا بمصدره.
- التحصيل والسداد المستقلان يحدّثان دفتر الطرف والقيد العام في المعاملة نفسها.
- قيود البيع والشراء والمردودات تُوازن وتُكتب مع أثر المخزون ضمن transaction واحدة.
- المخزون مستقل بحسب الفرع؛ لا تُكرر أرصدة النظام القديم في جميع الفروع.

خريطة الحسابات هي خريطة أساس قابلة للمراجعة وليست بديلًا عن اعتماد دليل الحسابات والسياسة المحاسبية للمنشأة. لا يوجد حتى الآن دفتر أستاذ كامل لكل الفروع/مراكز التكلفة والتسويات والضرائب التفصيلية.

## الضرائب وETA

النسبة الافتراضية على مستوى الشركة وقيمتها الافتراضية صفر. لا تُفرض نسبة واحدة على كل السلع؛ يجب أن يصنف المحاسب كل سلعة/معاملة من حيث الخضوع أو الإعفاء أو المعاملة ذات الصلة. تخزن المنتجات بيانات كود ETA وفئة ضريبية لأغراض التهيئة.

الـAPI الحالي ينشئ صفًا في `eta_document_queue` ويحدد حالة التهيئة فقط. لا يوقّع ولا يرسل مستندات ولا يستقبل الإشعارات؛ `submissionEnabled` يعيد `false` عمدًا. التوقيع والحقول وإصدارات أنواع المستندات يجب أن تطابق SDK الفعلي وقت الإصدار، ولا يصح تشغيل إرسال تجريبي أو إنتاجي دون شهادة الممول والاعتمادات واختبار ETA الرسمي.

## النسخ الاحتياطي

خدمة `backup` تعمل يوميًا افتراضيًا في Compose، تحفظ PostgreSQL custom-format dump داخل `./backups` وتتحقق من قراءة الفهرس وتحسب SHA-256. مدة الاحتفاظ الافتراضية 30 يومًا. راجع `docs/BACKUP_RESTORE.md` قبل أي استعادة.

## الاختبارات

```sh
npm install
npm run build
npm run migration:run
npm run test:domain
```

اختبار PostgreSQL/API لجهازين موجود في `test/two-device-postgres-smoke.mjs`، ويعمل ضمن GitHub Actions مع PostgreSQL service. يتأكد من عملية بيع offline معدّة على جهازين قبل الاتصال، قبول أول جهاز، رفض البيع المتعارض من الثاني، منع التكرار، سحب الحدث، توازن القيد، وظهور الفاتورة والتحصيل في كشف حساب العميل.

بيئة العمل التي أُعدت منها هذه النسخة لم يكن فيها PostgreSQL/Docker/Flutter، لذلك لم تُشغّل الترحيلات أو Nest runtime أو Flutter build فعليًا محليًا. لا تعتبر إعداد CI نتيجة اختبار مكتملة حتى يظهر نجاح تنفيذ الـworkflow.
