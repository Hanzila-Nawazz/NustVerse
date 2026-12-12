import { describe, expect, it } from "vitest";
import { pageList } from "../src/lib/archive";
import { looksLikeId, resolveSchool } from "../src/lib/schoolParam";

const seecs = { id: "0bd0c703-368c-461d-a73f-434d87fd0f11", name: "SEECS", abbreviation: "SEECS", campus_id: "h12" };
const a1 = { id: "a1", name: "A one", abbreviation: "A", campus_id: "c1" };
const a2 = { id: "a2", name: "A two", abbreviation: "A", campus_id: "c2" };
const schools = [seecs, a1, a2];

describe("resolveSchool", () => {
  it("accepts an id or an abbreviation in any case", () => {
    expect(resolveSchool(seecs.id, schools)).toBe(seecs.id);
    expect(resolveSchool("SEECS", schools)).toBe(seecs.id);
    expect(resolveSchool("seecs", schools)).toBe(seecs.id);
  });
  it("returns nothing for unknown values, such as an id from another database", () => {
    expect(resolveSchool("6f1c2a54-0000-4000-8000-000000000000", schools)).toBeUndefined();
    expect(resolveSchool("NOPE", schools)).toBeUndefined();
    expect(resolveSchool("", schools)).toBeUndefined();
  });
  it("needs a campus to pick between schools sharing an abbreviation", () => {
    expect(resolveSchool("a", schools)).toBeUndefined();
    expect(resolveSchool("a", schools, "c2")).toBe("a2");
  });
  it("tells ids from abbreviations", () => {
    expect(looksLikeId(seecs.id)).toBe(true);
    expect(looksLikeId("SEECS")).toBe(false);
  });
});

describe("pageList", () => {
  it("shows first, last, current and neighbours with gaps", () => {
    expect(pageList(1, 1)).toEqual([1]);
    expect(pageList(1, 2)).toEqual([1, 2]);
    expect(pageList(1, 9)).toEqual([1, 2, "gap", 9]);
    expect(pageList(5, 9)).toEqual([1, "gap", 4, 5, 6, "gap", 9]);
    expect(pageList(3, 9)).toEqual([1, 2, 3, 4, "gap", 9]);
    expect(pageList(9, 9)).toEqual([1, "gap", 8, 9]);
  });
});
