import type { Invoice, InvoiceProduct, InventoryProduct } from 'src/_mock/_data';

// ======================================================================
// Timezone-safe date helpers
// ======================================================================

/** Formats a local Date object as 'YYYY-MM-DD' without UTC shift. */
export function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Normalizes a stored date string ('YYYY-MM-DD', ISO timestamp, or legacy 'MM/DD/YYYY')
 * into a local 'YYYY-MM-DD' string. Returns null if invalid.
 */
export function normalizeDateString(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Already starts with YYYY-MM-DD: extract directly to avoid UTC midnight shift
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }

  // Legacy formats (e.g. MM/DD/YYYY)
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalISODate(parsed);
}

/**
 * Checks whether `rawDate` falls within [startDate, endDate] (inclusive).
 * Empty startDate or endDate acts as an open-ended bound.
 */
export function isDateInRange(
  rawDate: string | undefined | null,
  startDate: string,
  endDate: string
): boolean {
  const norm = normalizeDateString(rawDate);
  if (!norm) return false;
  if (startDate && norm < startDate) return false;
  if (endDate && norm > endDate) return false;
  return true;
}

// ======================================================================
// Shared profit & COGS calculations
// ======================================================================

export type ProductBuyingPriceLookup = {
  byId: Map<string, number>;
  byName: Map<string, number>;
};

export function buildProductBuyingPriceLookup(
  products: InventoryProduct[]
): ProductBuyingPriceLookup {
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const p of products) {
    byId.set(p.id, p.buyingPrice || 0);
    byName.set(p.name.trim().toLowerCase(), p.buyingPrice || 0);
  }
  return { byId, byName };
}

/**
 * Resolves the buying price for a single invoice line item:
 * 1. Use the line-level buyingPrice snapshot if > 0.
 * 2. Fall back to the current product buyingPrice (by productId/id, then name).
 * 3. Else 0.
 */
export function getLineBuyingPrice(
  item: InvoiceProduct,
  lookup: ProductBuyingPriceLookup
): number {
  const snapshot = item.buyingPrice;
  if (typeof snapshot === 'number' && Number.isFinite(snapshot) && snapshot > 0) {
    return snapshot;
  }
  const productId = (item as { productId?: string }).productId;
  if (productId && lookup.byId.has(productId)) {
    return lookup.byId.get(productId) ?? 0;
  }
  if (item.id && lookup.byId.has(item.id)) {
    return lookup.byId.get(item.id) ?? 0;
  }
  const byName = lookup.byName.get(item.name.trim().toLowerCase());
  return byName ?? 0;
}

/** Sums Revenue (HT — before TVA) across the given invoices. */
export function calcRevenueHT(invoices: Invoice[]): number {
  return invoices.reduce(
    (sum, inv) => sum + (Number.isFinite(inv.subtotal) ? inv.subtotal : 0),
    0
  );
}

/** Sums Cost of Goods Sold (COGS) across the given invoices. */
export function calcCOGS(invoices: Invoice[], products: InventoryProduct[]): number {
  const lookup = buildProductBuyingPriceLookup(products);
  let cogs = 0;
  for (const inv of invoices) {
    for (const item of inv.products) {
      cogs += getLineBuyingPrice(item, lookup) * item.quantity;
    }
  }
  return cogs;
}

/** Computes Revenue (HT), COGS, and Gross Profit = Revenue (HT) - COGS. */
export function calcProfitMetrics(
  invoices: Invoice[],
  products: InventoryProduct[]
): { revenueHT: number; cogs: number; grossProfit: number } {
  const revenueHT = calcRevenueHT(invoices);
  const cogs = calcCOGS(invoices, products);
  return {
    revenueHT,
    cogs,
    grossProfit: revenueHT - cogs,
  };
}
