import { describe, expect, it } from "vitest";
import type { SearchResult } from "../src/lib/api-types";
import { catalogueProposal, groupCourseMaterials, previewType, requestKind, suggestionHref } from "../src/lib/student";

const resource: SearchResult = {
  id: "resource", title: "Practice questions", course_id: "course", course_code: "CS-250",
  course_title: "Data Structures", school_id: "school", school_abbreviation: "SEECS",
  uploader_id: "uploader", uploader_name: "Test Student", term_id: "spring", term_year: 2026,
  term_season: "Spring", resource_type_id: "notes", resource_type_name: "Notes", content_kind: "files",
  helpful_count: 0, is_bookmarked: false, has_voted_helpful: false, file_formats: ["pdf"],
  total_bytes: 123, published_at: "2026-04-01T00:00:00Z", tags: [],
};

describe("student archive helpers", () => {
  it("groups offerings and resources by term and resource type, including unknown terms", () => {
    const terms = groupCourseMaterials([
      { id: "a", course_id: "course", term_id: "spring", term_year: 2026, term_season: "Spring", instructor_name: "Instructor" },
      { id: "b", course_id: "course", term_id: "spring", term_year: 2026, term_season: "Spring", instructor_name: "Instructor" },
      { id: "c", course_id: "course" },
    ], [
      resource,
      { ...resource, id: "quiz", resource_type_id: "quiz", resource_type_name: "Quiz" },
      { ...resource, id: "unknown", term_id: undefined, term_year: undefined, term_season: undefined },
    ]);
    expect(terms.map((term) => term.label)).toEqual(["Spring 2026", "Unknown term"]);
    expect([...terms[0].instructors]).toEqual(["Instructor"]);
    expect([...terms[0].types.keys()]).toEqual(["Notes", "Quiz"]);
    expect(terms[1].types.get("Notes")?.[0].id).toBe("unknown");
  });

  it("routes course suggestions to the course and instructor suggestions to filtered results", () => {
    expect(suggestionHref({ kind: "course", id: "course", label: "CS-250" })).toBe("/courses/course");
    expect(suggestionHref({ kind: "instructor", id: "teacher", label: "Instructor" })).toBe("/browse?instructor=teacher");
  });

  it("offers inline preview for PDFs and images only", () => {
    expect(previewType("pdf")).toBe("pdf");
    expect(previewType("png")).toBe("image");
    expect(previewType("jpg")).toBe("image");
    expect(previewType("zip")).toBeUndefined();
    expect(previewType("docx")).toBeUndefined();
    expect(previewType()).toBeUndefined();
  });

  it("names what a catalogue request is missing, including offerings stored as instructor requests", () => {
    expect(requestKind(catalogueProposal("course", "Algorithms", "CS-250", ""))).toBe("Missing course");
    expect(requestKind(catalogueProposal("instructor", "Instructor", "", "Teaches CS-250"))).toBe("Missing instructor");
    expect(requestKind(catalogueProposal("offering", "Instructor", "", "CS-250 / Spring 2026"))).toBe("Missing offering");
  });

  it("preserves offering context within the instructor request supported by the API", () => {
    expect(catalogueProposal("offering", " Instructor ", "ignored", " CS-250 / Spring 2026 ")).toEqual({
      kind: "instructor", proposed_name: "Instructor", proposed_code: undefined,
      details: "Missing offering: CS-250 / Spring 2026",
    });
    expect(catalogueProposal("course", " Algorithms ", " CS-250 ", " ")).toEqual({
      kind: "course", proposed_name: "Algorithms", proposed_code: "CS-250", details: undefined,
    });
  });
});
