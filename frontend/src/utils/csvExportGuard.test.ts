import { describe, expect, it } from "vitest";

// The CSV-injection fix lives in escapeCsvCell (exportUtils.ts). It was once "fixed" there while six pages built
// their own CSV and never called it. This fails if any page or component builds CSV cells by hand again.
const sources = import.meta.glob(["../pages/**/*.tsx", "../components/**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("CSV exports", () => {
  it("every export goes through escapeCsvCell, none quotes cells by hand", () => {
    const offenders = Object.entries(sources)
      .filter(([, text]) => /\.replace\(\/"\/g,\s*'""'\)/.test(text))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it("scans the pages (guards against a broken glob that finds nothing)", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });
});
