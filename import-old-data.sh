#!/bin/bash
# نقل بيانات النسخة القديمة لهذا المجلد الجديد (أمر واحد):
#   bash import-old-data.sh ~/storage/downloads/dukkan-next
# المجلد القديم بيتسب زي ما هو، وبيتاخد منه مجلد data بس.
set -e
cd "$(dirname "$0")"
OLD="${1:-}"
if [ -z "$OLD" ] || [ ! -d "$OLD/data" ]; then echo "اكتب مسار المجلد القديم (اللي جواه مجلد data). مثال:"; echo "  bash import-old-data.sh ~/storage/downloads/dukkan-next"; exit 1; fi
if [ -d data ] && [ "$(ls -A data 2>/dev/null)" ]; then mv data "data-before-import-$(date +%s)"; fi
cp -r "$OLD/data" ./data
echo "تم نقل بياناتك. شغّل: bash start-mobile.sh"
