export interface InvoiceInputLine {
  productId?: string;
  sku?: string;
  qty: unknown;
  price?: unknown;
  cost?: unknown;
  discount?: unknown;
}

export interface PurchaseInput {
  items?: InvoiceInputLine[];
  lines?: InvoiceInputLine[];
  discount?: unknown;
  taxRate?: unknown;
  paid?: unknown;
  supplierId?: string | null;
  partyId?: string | null;
  warehouseId?: string | null;
  force?: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  errors: ValidationIssue[];
}

export function parseFiniteNumber(value: unknown, fallback?: number): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : (fallback ?? null);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return fallback ?? null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : (fallback ?? null);
  }
  return fallback ?? null;
}

export function validatePositiveNumber(
  value: unknown,
  field: string,
  label: string
): { ok: true; value: number } | { ok: false; error: ValidationIssue } {
  const num = parseFiniteNumber(value);
  if (num === null || num <= 0) {
    return {
      ok: false,
      error: {
        field,
        message: `${label} يجب أن يكون رقماً أكبر من صفر`,
      },
    };
  }
  return { ok: true, value: num };
}

export function validateNonNegativeNumber(
  value: unknown,
  field: string,
  label: string,
  defaultValue = 0
): { ok: true; value: number } | { ok: false; error: ValidationIssue } {
  const num = parseFiniteNumber(value, defaultValue);
  if (num === null || num < 0) {
    return {
      ok: false,
      error: {
        field,
        message: `${label} يجب أن يكون رقماً يساوي صفر أو أكبر ولا يقبل قيماً سالبة`,
      },
    };
  }
  return { ok: true, value: num };
}

export function validatePurchasePayload(input: PurchaseInput): ValidationResult<{
  rawLines: InvoiceInputLine[];
  discount: number;
  taxRate: number | undefined;
  paid: number;
  partyId: string | null;
  warehouseId: string | null;
  force: boolean;
}> {
  const errors: ValidationIssue[] = [];
  const rawLines = Array.isArray(input.items)
    ? input.items
    : Array.isArray(input.lines)
    ? input.lines
    : [];

  if (!rawLines.length) {
    errors.push({
      field: "items",
      message: "يجب إضافة صنف واحد على الأقل قبل إرسال الفاتورة",
    });
  }

  rawLines.forEach((line, idx) => {
    const hasProduct = Boolean(
      (line.productId && String(line.productId).trim()) ||
        (line.sku && String(line.sku).trim())
    );
    if (!hasProduct) {
      errors.push({
        field: `items[${idx}].productId`,
        message: `الصنف في السطر ${idx + 1} مطلوب ولا يمكن تركه فارغاً`,
      });
    }

    const qtyCheck = validatePositiveNumber(
      line.qty,
      `items[${idx}].qty`,
      `الكمية في السطر ${idx + 1}`
    );
    if (!qtyCheck.ok) errors.push(qtyCheck.error);

    if (line.price !== undefined) {
      const priceCheck = validateNonNegativeNumber(
        line.price,
        `items[${idx}].price`,
        `السعر في السطر ${idx + 1}`
      );
      if (!priceCheck.ok) errors.push(priceCheck.error);
    }

    if (line.cost !== undefined) {
      const costCheck = validateNonNegativeNumber(
        line.cost,
        `items[${idx}].cost`,
        `التكلفة في السطر ${idx + 1}`
      );
      if (!costCheck.ok) errors.push(costCheck.error);
    }

    if (line.discount !== undefined) {
      const discCheck = validateNonNegativeNumber(
        line.discount,
        `items[${idx}].discount`,
        `خصم السطر ${idx + 1}`
      );
      if (!discCheck.ok) errors.push(discCheck.error);
    }
  });

  const discountCheck = validateNonNegativeNumber(input.discount, "discount", "الخصم");
  if (!discountCheck.ok) errors.push(discountCheck.error);

  const paidCheck = validateNonNegativeNumber(input.paid, "paid", "المدفوع");
  if (!paidCheck.ok) errors.push(paidCheck.error);

  let taxRate: number | undefined;
  if (input.taxRate !== undefined) {
    const taxCheck = validateNonNegativeNumber(input.taxRate, "taxRate", "نسبة الضريبة");
    if (!taxCheck.ok) {
      errors.push(taxCheck.error);
    } else if (taxCheck.value > 100) {
      errors.push({
        field: "taxRate",
        message: "نسبة الضريبة لا يمكن أن تتجاوز 100%",
      });
    } else {
      taxRate = taxCheck.value;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const partyIdRaw = input.supplierId ?? input.partyId ?? null;
  const partyId = partyIdRaw && String(partyIdRaw).trim() ? String(partyIdRaw).trim() : null;
  const warehouseId =
    input.warehouseId && String(input.warehouseId).trim()
      ? String(input.warehouseId).trim()
      : null;

  return {
    ok: true,
    errors: [],
    value: {
      rawLines,
      discount: (discountCheck as { ok: true; value: number }).value,
      taxRate,
      paid: (paidCheck as { ok: true; value: number }).value,
      partyId,
      warehouseId,
      force: Boolean(input.force),
    },
  };
}
