# ربط واتساب الرسمي بدكان

أضاف دكان مسارات استقبال Webhook والتحقق من توقيع Meta، وتخزين الرسائل الواردة ومنع تكرار تسليم الحدث، ومسارًا آمنًا لإرسال رسالة نصية من الخادم. أسرار Meta لا تُحفظ في المتصفح أو ملف بيانات المحل.

## متغيرات الخادم

ضع القيم التالية في بيئة تشغيل الخادم أو ملف أسرار محمي، ولا ترفعها إلى Git:

- `META_APP_SECRET`: App Secret من تطبيق Meta.
- `WHATSAPP_VERIFY_TOKEN`: قيمة عشوائية تختارها أنت وتدخلها في إعداد Webhook لدى Meta.
- `WHATSAPP_ACCESS_TOKEN`: رمز وصول WhatsApp Business Platform.
- `WHATSAPP_PHONE_NUMBER_ID`: معرّف رقم الهاتف في WhatsApp Business Account.
- `WHATSAPP_GRAPH_API_VERSION`: إصدار Graph API المعتمد لتطبيق Meta.

## إعداد Webhook

- Callback URL: `https://YOUR-DOMAIN/webhooks/whatsapp`
- Verify Token: نفس قيمة `WHATSAPP_VERIFY_TOKEN`.
- فعّل اشتراك `messages` في Webhook الخاص بـ WhatsApp Business Account.
- يجب أن يكون الخادم متاحًا عبر HTTPS عام، وأن يمرر Proxy ترويسة `X-Hub-Signature-256` كما أرسلتها Meta.

## مسارات دكان

- `GET /webhooks/whatsapp`: تحقق الاشتراك من Meta.
- `POST /webhooks/whatsapp`: يتحقق من HMAC-SHA256 باستخدام App Secret، ثم يخزن الرسائل الواردة وحالات الرسائل الصادرة ويزيل التكرار حسب Message ID.
- `GET /api/whatsapp/messages`: صندوق الرسائل للمالك بعد تسجيل الدخول.
- `POST /api/whatsapp/send`: إرسال نص للعميل؛ جسم الطلب `{ "to": "2010...", "text": "..." }`.

## حدود النسخة الحالية

هذه طبقة تكامل خادمية أولية مختبرة، وليست اعتماد Meta أو تجربة إنتاجية على رقم حقيقي. يلزم إكمال إعداد تطبيق Meta وWABA والرقم والاشتراكات والموافقات، ثم اختبار الرسائل والقوالب وسياسات opt-in ونافذة خدمة العملاء والتسعير. واجهة صندوق وارد مرئية للموظفين، والمرفقات والقوالب والوسائط وتعدد الشركات لكل رقم واتساب مراحل تالية قبل اعتبار التكامل مكتملًا تجاريًا.
