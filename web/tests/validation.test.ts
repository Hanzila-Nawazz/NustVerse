import { describe, expect, it } from "vitest";
import { safeNext } from "../src/lib/auth";
import { MAX_UPLOAD_BYTES, validateMaterialUrl, validateNustEmail, validatePassword, validateUploadFiles } from "../src/lib/validation";

describe("form validation", () => {
  it("uses exact allowed domains and normalizes the entered address", () => {
    expect(validateNustEmail(" Student@Example.Test ", ["example.test"])).toBeNull();
    expect(validateNustEmail("student@sub.example.test", ["example.test"])).toBeTruthy();
    expect(validateNustEmail("student@example.test", [])).toBeTruthy();
    expect(validateNustEmail("student@@example.test")).toBeTruthy();
  });

  it("matches the password rule", () => {
    expect(validatePassword("Software@1")).toBeNull();
    expect(validatePassword("software@24")).toBe("Your password still needs a capital letter.");
    expect(validatePassword("lettersOnly")).toBeTruthy();
    expect(validatePassword("abc123")).toBeTruthy();
    expect(validatePassword(`1${"a".repeat(128)}`)).toBeTruthy();
  });

  it("checks file count, size, names, and API formats", () => {
    const file = (name: string, size = 5) => ({ name, size }) as File;
    expect(validateUploadFiles(["PDF", "docx", "xlsx", "jpeg", "png"].map((ext) => file(`paper.${ext}`, MAX_UPLOAD_BYTES)))).toBeNull();
    expect(validateUploadFiles(Array.from({ length: 6 }, () => file("notes.pdf")))).toBeTruthy();
    expect(validateUploadFiles([file("large.zip", MAX_UPLOAD_BYTES + 1)])).toBeTruthy();
    expect(validateUploadFiles([file("empty.pdf", 0)])).toBeTruthy();
    expect(validateUploadFiles([file("fake.exe")])).toBeTruthy();
    expect(validateUploadFiles([file("a/b.pdf")])).toBeTruthy();
  });

  it("allows link revisions with HTTP or HTTPS and excludes credential and script URLs", () => {
    expect(validateMaterialUrl("http://example.test/notes")).toBeNull();
    expect(validateMaterialUrl("https://example.test/notes")).toBeNull();
    expect(validateMaterialUrl("https://user:pass@example.test/notes")).toBeTruthy();
    expect(validateMaterialUrl("javascript:alert(1)")).toBeTruthy();
  });

  it("keeps auth redirects on the local site", () => {
    expect(safeNext("/browse?q=CS-344")).toBe("/browse?q=CS-344");
    expect(safeNext("//other.test")).toBe("/profile");
    expect(safeNext("/\\other.test")).toBe("/profile");
    expect(safeNext("https://other.test")).toBe("/profile");
  });
});
