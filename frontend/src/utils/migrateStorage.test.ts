import { describe, expect, it } from "vitest";
import { migrateStorage } from "./migrateStorage";

function fakeStorage(initial: Record<string, string>) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

describe("migrateStorage", () => {
  it("moves old keys to the new names and removes the old ones", () => {
    const s = fakeStorage({ stockledger_locale: "hi", "agrotech-theme": "dark", agrotech_current_org: "org1", unrelated: "x" });
    migrateStorage(s);
    expect(s.dump()).toEqual({ stockwell_locale: "hi", "stockwell-theme": "dark", stockwell_current_org: "org1", unrelated: "x" });
  });
  it("never overwrites a value already saved under the new name", () => {
    const s = fakeStorage({ stockledger_locale: "hi", stockwell_locale: "en" });
    migrateStorage(s);
    expect(s.dump()).toEqual({ stockwell_locale: "en" });
  });
  it("does nothing when there is nothing to move, and survives broken storage", () => {
    const s = fakeStorage({});
    migrateStorage(s);
    expect(s.dump()).toEqual({});
    expect(() => migrateStorage({ getItem: () => { throw new Error("blocked"); }, setItem: () => {}, removeItem: () => {} })).not.toThrow();
  });
});
