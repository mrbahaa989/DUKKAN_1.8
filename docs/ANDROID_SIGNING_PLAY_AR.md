# توقيع Android ونشر Google Play

## هوية التطبيق الثابتة

- Package/Application ID الحالي الذي يولده workflow هو `com.dukkan.dukkan_mobile`.
- لا تغيّر Package ID بعد قبول أول إصدار، وإلا لن يعتبر إصدارًا تحديثًا لنفس التطبيق.
- اعتماد التوقيع يتطلب تطوير أو إنتاج APK/AAB بحرف SHA ثابت.

المفتاح المحلي أنشئه بإذن على الجهاز فقط ولا ترفعه إلى المستودع أو المحادثات:

```text
SHA-1:  AE:2D:05:E2:B1:B9:45:76:F4:0D:1C:CF:20:07:C9:22:70:EE:BD:4F
SHA-256: 3A:DD:D2:1A:55:82:5C:FA:3F:FA:8F:AF:9B:DF:FA:9A:D4:3B:0F:61:07:5A:E6:4A:C8:46:94:23:80:BC:67:93
```

يسجّل هذا المفتاح في Play App Signing، ويجب الاحتفاظ بنسخته وعجله فقط في مكان آمن خارج Git وحساب GitHub.

## إعداد أسرار GitHub

الملف الآمن محليًا:

```text
/root/.config/dukkan/android-release.env
```

لا تشارك ملف البيئة أو keystore من طرفيات عامة. اربط أسرار المستودع يدويًا من GitHub:

```text
Settings > Secrets and variables > Actions > New repository secret
```

أنشئ هذه الأسرار الأربعة:

| اسم السر | القيمة |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | محتوى keystore بترميز base64 |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة مرور keystore |
| `ANDROID_KEY_ALIAS` | `dukkan_release` |
| `ANDROID_KEY_PASSWORD` | كلمة مرور مفتاح Alias |

يمكن رفعها من shell موثوق محليًا دون تمرير كلمة السر في سجل أوامر shell العادي:

```bash
set -a
. /root/.config/dukkan/android-release.env
set +a

printf '%s' "$ANDROID_KEYSTORE_BASE64" | gh secret set ANDROID_KEYSTORE_BASE64
printf '%s' "$ANDROID_KEYSTORE_PASSWORD" | gh secret set ANDROID_KEYSTORE_PASSWORD
printf '%s' "$ANDROID_KEY_ALIAS" | gh secret set ANDROID_KEY_ALIAS
printf '%s' "$ANDROID_KEY_PASSWORD" | gh secret set ANDROID_KEY_PASSWORD
```

يجب تشغيل الأمر داخل المستودع أو تمرير `-R owner/repo`. لا يمكن الوكيل الحالي رفع الأسرار إذا كان GitHub token لا يملك صلاحية `repo/actions/secrets`.

## workflow والإصدار

شغّل `Platform verification` يدويًا من GitHub Actions. عند وجود الأسرار الأربعة سيبني workflow:

- APK Release موقّع.
- AAB Release موقّع.
- SHA-1/SHA-256 للمفتاح.
- التحقق عبر `apksigner`.

بدون الأسرار يبني workflow إصدارًا unsigned ولا يرفع آثار توقيع، ولا يجوز رفعه كإصدار موجه للعملاء.

## Google Play Console

قبل الرفع:

1. أنشئ تطبيقًا بحزمة `com.dukkan.dukkan_mobile`.
2. اضبط اسم التطبيق والوصف والعلامة وأيقونة وسكرينشوتات واتفاقية الخصوصية.
3. اختر تصنيف التطبيق والمحتوى والفئات والإعلانات والبيانات المجمعة.
4. استخدم Play App Signing وGoogle Developer Program account المملوك لمؤسسة صاحبة النظام.
5. ارفع أول مرة إلى Internal testing.
6. اختبر التثبيت والتحديث واللغة RTL وأذونات الإنترنت والأجهزة.
7. بعد قبول الاختبار الداخلي انتقل تدريجيًا إلى Closed/Open/Production.

لا ترفع إصدارًا Production قبل اختبار بيع حقيقي ودعم offline وجهازين والمصالحات الضريبية والمحاسبية والميزان والطابعة والباركود.

## التحديثات المستقبلية

- احتفظ بالحزمة وملف keystore وpassword خارج المستودع.
- لا تعيد إنشاء مفتاح جديد لنفس الحزمة بعد أول نشر.
- لا تغيّر applicationId.
- ارفع رقم versionCode مع كل إصدار قبل build.
- احتفظ backup مشفرًا للمفتاح وسر نسخه للمالك المعتمد.

## استعادة أو فقدان المفتاح

لا يمكن تحديث تطبيق منشور بمفتاح توقيع مختلف إلا إذا استخدم Play App Signing مسارًا جديدًا معتمداً، أو تم إصدار تطبيق جديد بعهدة مستخدمين. لا تنشئ مفتاحًا بديلاً دون قرار رسمي من مالك التطبيق.
