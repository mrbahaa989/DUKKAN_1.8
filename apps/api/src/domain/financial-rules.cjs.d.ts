export interface FinancialDocument {
  subtotal: number; discount: number; taxRate: number; tax: number; total: number; taxable: number;
}
export interface JournalAmount { code: string; debit: number; credit: number; }
export interface ReturnLineAmount { net: number; tax: number; cost: number; total: number; }
export function round2(value: number): number;
export function calculateDocument(subtotal: number, discount?: unknown, taxRate?: unknown, taxAmount?: unknown, total?: unknown): FinancialDocument;
export function isBalanced(lines: JournalAmount[], tolerance?: number): boolean;
export function calculateReturnLine(input: { quantity: number; unitPrice: number; unitCost: number; discountRatio: number; taxRatio: number; }): ReturnLineAmount;
export function discountedUnitCost(unitCost: number, discountRatio: number): number;
export function allocateSaleLines<T extends { quantity: number; unitPrice: number; unitCost: number }>(lines: T[], document: FinancialDocument): Array<T & { grossAmount: number; discountAmount: number; netAmount: number; taxAmount: number; costAmount: number }>; 

export function calculatePurchaseReturnJournal(input: { netAmount: number; taxAmount: number; carryingValue: number; refundMethod?: 'cash' | 'credit' }): { total: number; difference: number; lines: JournalAmount[] };
