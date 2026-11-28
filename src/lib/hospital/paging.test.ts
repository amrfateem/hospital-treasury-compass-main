import { describe, expect, it } from "vitest";
import { dayPages, pageCount, pageSlice } from "./paging";

const day = (n: number) => ({
  date: `2026-11-${String(n).padStart(2, "0")}`,
  items: Array.from({ length: n }),
});

describe("list paging", () => {
  it("shows every row exactly once across pages", () => {
    const rows = Array.from({ length: 137 }, (_, i) => i);
    const seen: number[] = [];
    for (let p = 0; p < pageCount(rows.length, 50); p++) seen.push(...pageSlice(rows, p, 50));
    expect(seen).toEqual(rows);
    expect(pageSlice(rows, 0, 50)).toHaveLength(50);
    expect(pageSlice(rows, 99, 50)).toEqual(rows.slice(100));
  });
  it("clamps a page that no longer exists instead of showing nothing", () => {
    const rows = Array.from({ length: 10 }, (_, i) => i);
    expect(pageSlice(rows, 7, 50)).toEqual(rows);
    expect(pageSlice([], 3)).toEqual([]);
    expect(pageCount(0)).toBe(1);
  });
  it("keeps each day whole when paging grouped rows", () => {
    const days = [day(30), day(30), day(5), day(40), day(2)];
    const pages = dayPages(days, 50);
    expect(pages.map((p) => p.map((d) => d.items.length))).toEqual([
      [30, 30],
      [5, 40, 2],
    ]);
    expect(pages.flat()).toEqual(days);
  });
  it("does not drop or split a very busy day", () => {
    const days = [day(3), day(400), day(4)];
    const pages = dayPages(days, 50);
    expect(pages.flat()).toEqual(days);
    expect(pages.some((p) => p.includes(days[1]!))).toBe(true);
  });
});
