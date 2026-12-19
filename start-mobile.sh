#!/data/data/com.termux/files/usr/bin/bash
# تشغيل دكان محليًا على أندرويد باستخدام Termux وفتح الواجهة إن كانت أداة Termux:API متاحة.
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js غير مثبت. نفّذ: pkg install nodejs-lts"
  exit 1
fi
export PORT="${PORT:-3000}"
export DATA_DIR="${DATA_DIR:-$PWD/data}"
mkdir -p "$DATA_DIR"
URL="http://127.0.0.1:${PORT}"
echo "دكان يعمل الآن على هذا الهاتف: ${URL}"
echo "بياناتك محفوظة في: ${DATA_DIR}"
node server.js &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
sleep 2
if command -v termux-open-url >/dev/null 2>&1; then
  termux-open-url "$URL" || true
else
  echo "افتح Chrome واكتب: ${URL}"
fi
wait "$SERVER_PID"
