import { describe, expect, it } from "vitest";
import { escapeCsvCell } from "./exportUtils";

describe("escapeCsvCell (finding 13)", () => {
  it("defuses text that spreadsheets would run as a formula", () => {
    for (const bad of ['=HYPERLINK("http://evil","x")', "+1+1", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"]) {
      expect(escapeCsvCell(bad).startsWith(`"'`)).toBe(true);
    }
  });
  it("keeps ordinary text, empty cells and real numbers unchanged", () => {
    expect(escapeCsvCell("Steel rod")).toBe('"Steel rod"');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(-5)).toBe('"-5"');
    expect(escapeCsvCell(12.5)).toBe('"12.5"');
  });
  it("leaves text that is only a number alone, since pages pass counts as strings", () => {
    expect(escapeCsvCell("-5")).toBe('"-5"');
    expect(escapeCsvCell("12.50")).toBe('"12.50"');
    expect(escapeCsvCell("+3")).toBe('"+3"');
    // ...but not a number followed by something
    expect(escapeCsvCell("-5+HYPERLINK(1)").startsWith(`"'`)).toBe(true);
    expect(escapeCsvCell("1+1")).toBe('"1+1"');
  });
  it("doubles quotes", () => {
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
  });
});
