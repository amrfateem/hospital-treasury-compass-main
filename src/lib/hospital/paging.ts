/**
 * Paging for long lists. The ledger keeps years of receipts and transactions, so a page must
 * render a bounded number of rows; without paging a month of receipts froze the browser.
 */
export const PAGE_SIZE = 50;

/** The slice of `rows` that belongs to `page`; keeps the page inside range as filters shrink. */
export function pageSlice<T>(rows: readonly T[], page: number, perPage = PAGE_SIZE): T[] {
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const current = Math.min(Math.max(0, page), pages - 1);
  return rows.slice(current * perPage, current * perPage + perPage);
}

export function pageCount(total: number, perPage = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / perPage));
}

/**
 * Groups day-bucketed rows into pages without splitting a day, so each day header keeps its own
 * count and total. A day is the smallest unit; a day bigger than `perPage` stays on one page.
 */
export function dayPages<D extends { items: readonly unknown[] }>(
  days: readonly D[],
  perPage = PAGE_SIZE,
): D[][] {
  const pages: D[][] = [];
  let current: D[] = [];
  let count = 0;
  for (const day of days) {
    if (count >= perPage && current.length) {
      pages.push(current);
      current = [];
      count = 0;
    }
    current.push(day);
    count += day.items.length;
  }
  if (current.length) pages.push(current);
  return pages;
}
