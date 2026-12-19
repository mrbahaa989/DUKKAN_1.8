// Offline backup / restore / export for the Dukkan data folder (works for the SQLite and legacy JSON stores).
//   node scripts/backup-tool.js backup            write dukkan-<time>.json (+ a .db snapshot) to the backup folder
//   node scripts/backup-tool.js restore [file]    restore the newest (or the named) .json backup
//   node scripts/backup-tool.js check             verify the database file is intact
//   node scripts/backup-tool.js list              list backups
// The server keeps the database locked while it runs. Stop it first, or use "النسخ الاحتياطي" inside the app
// (Settings > System), which takes a consistent backup without stopping anything.
// Environment: DATA_DIR (default ./data), BACKUP_DIR (default /sdcard/Download/dokkan-backups on Android/Termux, else ./backups-export).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from '../src/store.js';

const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const backupDir = path.resolve(process.env.BACKUP_DIR || (fs.existsSync('/sdcard/Download') ? '/sdcard/Download/dokkan-backups' : 'backups-export'));
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const fail = (message) => { console.error(message); process.exit(1); };

function open() {
  try { return createStore(dataDir, { backend: process.env.DUKKAN_STORAGE }); } catch (error) { return fail(`تعذر فتح البيانات: ${error.message}`); }
}
const looksLikeBackup = (d) => d && typeof d === 'object' && d.admin && d.meta?.secret && Array.isArray(d.products) && Array.isArray(d.sales);
const listJson = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => /^dukkan-.*\.json$/.test(f)).sort() : []);

function backup() {
  fs.mkdirSync(backupDir, { recursive: true });
  const store = open();
  try {
    const data = store.load();
    if (!data) return fail(`لا توجد بيانات في ${dataDir}`);
    const name = `dukkan-${stamp()}`;
    fs.writeFileSync(path.join(backupDir, `${name}.json`), JSON.stringify(data));
    if (store.kind === 'sqlite') store.snapshotTo(path.join(backupDir, `${name}.db`));
    console.log(`تم حفظ نسخة احتياطية: ${path.join(backupDir, name)}.json${store.kind === 'sqlite' ? ' (+ .db)' : ''}`);
  } finally { store.close(); }
}

function restore(fileArg) {
  const name = fileArg ? path.basename(fileArg) : listJson().pop();
  if (!name) return fail(`لا توجد ملفات نسخ احتياطية في: ${backupDir}`);
  const source = path.join(backupDir, name);
  if (!fs.existsSync(source)) return fail(`الملف غير موجود: ${source}`);
  let data;
  try { data = JSON.parse(fs.readFileSync(source, 'utf8')); } catch { return fail('ملف النسخة الاحتياطية تالف (JSON غير صالح).'); }
  if (!looksLikeBackup(data)) return fail('الملف ده مش نسخة احتياطية صالحة من دكان.');
  fs.mkdirSync(backupDir, { recursive: true });
  // Keep whatever is there now, so a wrong restore can be undone.
  const current = open();
  try {
    if (current.load()) {
      const safety = path.join(backupDir, `dukkan-pre-restore-${stamp()}`);
      fs.writeFileSync(`${safety}.json`, JSON.stringify(current.load()));
      console.log(`تم حفظ نسخة أمان قبل الاستعادة: ${safety}.json`);
    }
  } finally { current.close(); }
  for (const f of ['dukkan.db', 'dukkan.db-wal', 'dukkan.db-shm', 'dukkan.json']) fs.rmSync(path.join(dataDir, f), { force: true });
  const fresh = open();
  try {
    fresh.save(data);
    fresh.close();
    const check = open();
    const back = check.load();
    check.close();
    if (!looksLikeBackup(back) || back.sales.length !== data.sales.length) return fail('فشل التحقق بعد الاستعادة. استخدم نسخة الأمان.');
    console.log(`تمت الاستعادة بنجاح من: ${source} (${back.products.length} منتج، ${back.sales.length} فاتورة)`);
  } catch (error) { fail(`فشلت الاستعادة: ${error.message}`); }
}

function check() {
  const store = open();
  try {
    const result = store.integrity();
    console.log(`${result.ok ? 'سليمة' : 'تالفة'} (${store.kind}): ${result.detail}`);
    process.exitCode = result.ok ? 0 : 1;
  } finally { store.close(); }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'backup') backup();
else if (cmd === 'restore') restore(arg);
else if (cmd === 'check') check();
else if (cmd === 'list') { for (const f of listJson()) console.log(f); }
else fail('الاستخدام: node scripts/backup-tool.js [backup|restore [ملف]|check|list]');
