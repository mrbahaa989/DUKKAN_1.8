# متطلبات مصلحة الضرائب المصرية — ETA

## ما يجهزه Dukkan حاليًا

- الملف الضريبي للممول: الاسم القانوني ورقم التسجيل وكود النشاط.
- حقول تعريف عنصر GS1/EGS وفئة ضريبية على بطاقة الصنف.
- قائمة انتظار لمستندات الفواتير والإيصالات والمرتجعات، وحالات تهيئة مثل `needs_configuration`, `needs_item_codes`, `ready_for_signing`.
- حالة الربط لا تُظهر أن المستند قُبل؛ خاصية `submissionEnabled` مغلقة عمدًا إلى أن ينفذ التوقيع والإرسال الرسميان.

## متطلبات الإصدار والتوقيع حسب وثائق ETA الرسمية

- وثائق ETA الرسمية توضح أن الربط يتطلب تسجيل الملف الرقمي للممول، وتسجيل أنظمة ERP/POS، واعتمادات API، وشهادة eSeal بصيغة X.509، والتعامل مع واجهات المستندات والاستعلام والإشعارات عبر قنوات TLS.
- عملية التوقيع الرسمية تشمل إنشاء JSON/XML، وتكوين canonical representation، وحساب SHA-256، ثم إنشاء توقيع CADES-BES وإدراجه في المستند قبل إرساله.
- لا يجوز تثبيت إصدار قديم افتراضيًا: صفحة ETA لأنواع المستندات توضح تقاعد Receipt وReturn Receipt 1.0 و1.1 واستخدام 1.2 أو أحدث، ويجب فحص الإصدارات النشطة مرة أخرى وقت التكامل.

## ما يلزم قبل تشغيل الإرسال

1. تسجيل الملف الرقمي للممول والنظام/أجهزة POS لدى مصلحة الضرائب وفق مسار التسجيل الرسمي.
2. الحصول على اعتمادات النظام وشهادة/وسيلة الختم الإلكتروني الفعلية وتخزينها في خزانة أسرار آمنة، لا في المستودع.
3. جلب أنواع المستندات وإصداراتها النشطة من SDK الرسمي وقت التنفيذ. يجب أن يتطابق المستند مع البنية السارية عند تاريخ إصداره.
4. توليد JSON/XML وفق البنية الرسمية، وحساب التوقيع المعتمد ودمج التوقيع الصحيح.
5. إرسال مستندات اختبار على بيئة pre-production، معالجة أخطاء الرفض والإشعارات والاستعلام عن النتيجة النهائية، ثم تنفيذ قبول رسمي قبل Production.
6. بناء mapping محاسبي وضريبي لكل سلعة ونوع ضريبة/إعفاء وفق نشاط وملف الممول ومراجعة المحاسب.

## حدود الإصدار الحالي

هذا المستودع لا يوقع CAdES/eSeal ولا ينفذ API calls إلى ETA. لا يوجد فيه ربط موثق لاعتمادات الممول الفعلية، ولا ينبغي إرسال payload داخلي إلى ETA على أنه مستند مكتمل. ضريبة الشركة الحالية إعداد افتراضي واحد، وليست محرك تصنيف ضريبي متعدد الأصناف؛ لا تُعامل هذه النسبة كحكم قانوني لجميع السلع.

المراجع الرسمية: https://sdk.invoicing.eta.gov.eg/start/ ، https://sdk.invoicing.eta.gov.eg/signature-creation/ ، https://sdk.invoicing.eta.gov.eg/einvoicingapi/01-submit-documents/ ، https://sdk.invoicing.eta.gov.eg/types/ ، https://sdk.invoicing.eta.gov.eg/documents/receipt-v1-2/ ، https://sdk.invoicing.eta.gov.eg/documents/return-receipt-v1-2/

مراجع إضافية للممولين:

- ETA SDK: https://sdk.invoicing.eta.gov.eg/
- Getting started: https://sdk.invoicing.eta.gov.eg/start/
- Common API وأنواع المستندات: https://sdk.invoicing.eta.gov.eg/api/ وhttps://sdk.invoicing.eta.gov.eg/types/
- Submit Documents: https://sdk.invoicing.eta.gov.eg/einvoicingapi/01-submit-documents/
- أدلة الممولين: https://www.eta.gov.eg/ar/content/adlt-almmwlyn-lltaml-m-alfatwrt-alalktrwnyt


## مصادر ETA الرسمية التي يجب مراجعتها عند التنفيذ

- [بدء التكامل ومتطلبات الملف الرقمي والاعتمادات وشهادة eSeal](https://sdk.invoicing.eta.gov.eg/start/)
- [تعريف واجهات API للفواتير والإيصالات](https://sdk.invoicing.eta.gov.eg/)
- [Integration Toolkit للإيصال الإلكتروني والعمل دون اتصال](https://sdk.invoicing.eta.gov.eg/toolkit/home/)

توضح المصلحة أن التكامل يعتمد على ملف ممول رقمي، وتسجيل أنظمة ERP/POS واعتمادات API وشهادة eSeal؛ كما أن Toolkit يدعم إصدارًا وتحققًا وتوقيعًا محليًا في سيناريوهات Offline، مع عمليات تتطلب الاتصال عند المزامنة. يجب مطابقة تفاصيل الإصدار النشط من وثائق SDK عند بدء التنفيذ.
