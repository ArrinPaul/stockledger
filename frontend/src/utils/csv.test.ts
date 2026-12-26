import { describe, expect, it } from "vitest";
import { csvNumber, findColumns, parseCsv } from "./csv";
import { escapeCsvCell } from "./exportUtils";

describe("reading CSV files", () => {
  it("finds the separator, keeps quoted text, and knows the line of every row", () => {
    const { delimiter, rows } = parseCsv('\uFEFFname;quantity\r\n"Bolt; M8";2,5\r\n\r\n"two\nlines";3\r\nlast;4');
    expect(delimiter).toBe(";");
    expect(rows.map((r) => [r.line, ...r.cells])).toEqual([[1, "name", "quantity"], [2, "Bolt; M8", "2,5"], [4, "two\nlines", "3"], [6, "last", "4"]]);
    expect(csvNumber("2,5", ";")).toBe(2.5);
    expect(csvNumber("2,5", ",")).toBeNaN();
    expect(csvNumber(" ", ",")).toBeNaN();
  });

  it("matches headings whatever their spelling, and says which are missing", () => {
    const columns = [{ key: "name", label: "Name", required: true }, { key: "stockQuantity", label: "Stock quantity", required: true }, { key: "unit", label: "Unit", aliases: ["इकाई"] }];
    const { at, missing } = findColumns(["NAME", "इकाई"], columns);
    expect([at("name"), at("unit"), at("stockQuantity")]).toEqual([0, 1, -1]);
    expect(missing.map((c) => c.key)).toEqual(["stockQuantity"]);
    expect(findColumns(["Stock Quantity"], columns).at("stockQuantity")).toBe(0);
  });

  it("reads back what the app exports, also names that look like a formula", () => {
    const cells = ["=Total", 'a "b", c', "-5", "plain"];
    expect(parseCsv(`a,b,c,d\n${cells.map(escapeCsvCell).join(",")}`).rows[1].cells).toEqual(cells);
  });
});

describe("dates in files", () => {
  it("are written so that a spreadsheet can sort them, in every language", async () => {
    const { sortableDateTime } = await import("../i18n");
    expect(sortableDateTime(Date.UTC(2026, 0, 5, 9, 3, 7), "Asia/Kolkata")).toBe("2026-01-05 14:33:07");
  });
});
