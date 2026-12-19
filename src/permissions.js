// Employee permissions. The owner can do everything. Everyone else gets a set of permission keys.
export const PERMS = {
  sell: 'البيع بالكاشير',
  discount: 'إعطاء خصم',
  refund: 'عمل مرتجع',
  collect: 'تحصيل من العملاء',
  customers: 'إضافة وتعديل العملاء',
  stock: 'استلام وجرد المخزون',
  products: 'إضافة وتعديل المنتجات',
  cost: 'رؤية التكلفة والأرباح',
  purchases: 'المشتريات والموردين',
  expenses: 'المصروفات',
  accounting: 'الحسابات والتقارير المالية',
  reports: 'تقارير المبيعات',
  warehouses: 'المخازن والتحويلات',
  audit: 'الورديات وسجل المراجعة',
  crm: 'فرص البيع وعروض الأسعار',
  restaurant: 'خدمة المطعم: الطاولات والطلبات',
  kitchen: 'شاشة المطبخ',
};

export const ROLES = {
  cashier: { label: 'كاشير', perms: ['sell'] },
  senior: { label: 'كاشير أول', perms: ['sell', 'discount', 'collect', 'customers', 'stock', 'crm'] },
  stock: { label: 'أمين مخزن', perms: ['stock', 'products', 'warehouses', 'cost'] },
  accountant: { label: 'محاسب', perms: ['collect', 'customers', 'purchases', 'expenses', 'accounting', 'reports', 'cost', 'audit', 'crm'] },
  waiter: { label: 'ويتر', perms: ['restaurant'] },
  kitchen: { label: 'مطبخ', perms: ['kitchen'] },
  manager: { label: 'مدير', perms: Object.keys(PERMS) },
};
// The old single cashier PIN keeps working with these permissions.
export const LEGACY_STAFF = { label: 'كاشير', perms: ['sell', 'discount', 'stock'] };

// [method, pattern, permission, mode]. mode 'gate' = 403 without the permission,
// 'elevate' = holders get the owner view of that one route, everyone else keeps the staff view.
// Anything not listed here keeps its own built-in rules (owner-only routes stay owner-only).
const R = [
  ['*', /^\/api\/crm\/(deals|quotes)/, 'crm', 'gate'],
  ['GET', /^\/api\/crm\/reorder$/, 'purchases', 'elevate'],
  ['POST', /^\/api\/sales$/, 'sell', 'gate'],
  ['*', /^\/api\/orders/, 'sell', 'gate'],
  ['POST', /^\/api\/quote$/, 'sell', 'gate'],
  ['POST', /^\/api\/sales\/\d+\/refund$/, 'refund', 'elevate'],
  ['GET', /^\/api\/reports\/breakdown$/, 'cost', 'elevate'],
  ['GET', /^\/api\/(sales|overview|report|reports\/.*)$/, 'reports', 'elevate'],
  ['GET', /^\/api\/sales\.csv$/, 'reports', 'elevate'],
  ['GET', /^\/api\/products$/, 'cost', 'elevate'],
  ['*', /^\/api\/products(\/|\.csv$)/, 'products', 'elevate'],
  ['POST', /^\/api\/products\/import$/, 'products', 'elevate'],
  ['POST', /^\/api\/stock\/(receive|count)$/, 'stock', 'gate'],
  ['*', /^\/api\/batches/, 'stock', 'elevate'],
  ['*', /^\/api\/(warehouses|transfers)/, 'warehouses', 'elevate'],
  ['*', /^\/api\/parties\/[^/]+\/payments$/, 'collect', 'elevate'],
  ['POST', /^\/api\/books\/parties\/[\w-]+\/payment$/, 'collect', 'elevate'],
  ['PUT', /^\/api\/books\/parties\/[\w-]+$/, 'customers', 'elevate'],
  ['*', /^\/api\/books\/expenses/, 'expenses', 'elevate'],
  ['*', /^\/api\/books\/purchases/, 'purchases', 'elevate'],
  ['GET', /^\/api\/(shifts$|audit-logs)/, 'audit', 'elevate'],
  ['*', /^\/api\/books\/(dashboard|health|reconcile|accounts|journal|ledger|trial-balance|income|balance-sheet|vat|cashbook|aging)/, 'accounting', 'elevate'],
];
/**
 * @returns {{ who: 'owner'|'staff', denied: boolean }} the privilege this request runs with
 */
export function resolve(perms, isOwner, method, path) {
  if (isOwner) return { who: 'owner', denied: false };
  for (const [m, re, perm, mode] of R) {
    if ((m === '*' || m === method) && re.test(path)) {
      const has = perms.includes(perm);
      if (mode === 'gate') return { who: 'staff', denied: !has };
      return { who: has ? 'owner' : 'staff', denied: false };
    }
  }
  return { who: 'staff', denied: false };
}
