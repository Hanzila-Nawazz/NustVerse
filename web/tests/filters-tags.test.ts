import { describe, expect, it } from "vitest";
import { courseLabel, courseShort, courseText, isPlaceholderCode } from "../src/lib/courseLabel";
import { disambiguateNames, disambiguateOptions, schoolCampusContext } from "../src/lib/optionLabels";
import { normaliseTag, splitTags, tagProblem } from "../src/lib/tags";

describe("courseLabel", () => {
  it("keeps official codes", () => {
    expect(courseLabel({ code: "CS-212", title: "Data Structures" })).toEqual({ code: "CS-212", title: "Data Structures" });
    expect(courseText({ code: "CS-212", title: "Data Structures" })).toBe("CS-212 · Data Structures");
    expect(isPlaceholderCode("EE-221-L", "Circuits Lab")).toBe(false);
  });
  it("hides placeholder codes", () => {
    expect(courseLabel({ code: "NO-CODE-ADVANCED-STATISTICS", title: "Advanced Statistics" }).code).toBeNull();
    expect(courseLabel({ code: "SE-210-SOFTWARE-DESIGN-AND-ARCHITECTURE", title: "Software Design and Architecture" }).code).toBeNull();
    expect(courseText({ code: "NO-CODE-ADVANCED-STATISTICS", title: "Advanced Statistics" })).toBe("Advanced Statistics (No code)");
    expect(courseShort({ code: "NO-CODE-X1", title: "X1" })).toBe("X1");
  });
});

describe("option disambiguation", () => {
  const schools = [{ id: "s1", abbreviation: "SCEE", campus_id: "c1" }, { id: "s2", abbreviation: "MCE", campus_id: "c2" }];
  const campuses = [{ id: "c1", name: "NUST H-12" }, { id: "c2", name: "NUST Risalpur Campus" }];
  it("appends school and short campus only to shared labels", () => {
    const rows = [
      { id: "p1", name: "BE Civil Engineering", school_id: "s1" },
      { id: "p2", name: "BE Civil Engineering", school_id: "s2" },
      { id: "p3", name: "BS Physics", school_id: "s1" },
    ];
    expect(disambiguateNames(rows, (row) => schoolCampusContext(row, schools, campuses)).map((row) => row.name)).toEqual([
      "BE Civil Engineering · SCEE, H-12", "BE Civil Engineering · MCE, Risalpur Campus", "BS Physics",
    ]);
  });
  it("prefers fields already on the row and leaves unique option lists alone", () => {
    expect(schoolCampusContext({ school_abbreviation: "NBS", campus_id: "c1" }, [], campuses)).toBe("NBS, H-12");
    const options = [{ value: "a", label: "One" }, { value: "b", label: "Two" }];
    expect(disambiguateOptions(options, () => "X")).toBe(options);
  });
});

describe("student tags", () => {
  it("normalises to lowercase letters, digits, hyphen and single spaces", () => {
    expect(normaliseTag("  Past   PAPER_2024! ")).toBe("past paper 2024");
    expect(splitTags("Quiz, quiz ,mid-term,,")).toEqual(["quiz", "mid-term"]);
  });
  it("checks length", () => {
    expect(tagProblem("a")).toBeTruthy();
    expect(tagProblem("a".repeat(25))).toBeTruthy();
    expect(tagProblem("ok")).toBeUndefined();
    expect(tagProblem("--")).toBeTruthy();
  });
});
