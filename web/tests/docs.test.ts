import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sitemap from "../src/app/sitemap";
import { docsHref, docsPages } from "../src/lib/docs/pages";
import { marksOf, restOf } from "../src/lib/docs/screens";
import { explanations } from "../src/lib/explain";

const shots = docsPages.flatMap((page) => page.screens.map((screen) => screen.shot));

describe("documentation", () => {
  it("has a picture for every screen, and no picture is left over", () => {
    expect(shots.filter((shot) => !existsSync(`src/assets/docs/${shot}.webp`))).toEqual([]);
    expect(readdirSync("src/assets/docs").map((name) => name.replace(".webp", "")).filter((name) => !shots.includes(name))).toEqual([]);
  });

  it("numbers parts that have a text, each once on a page", () => {
    for (const page of docsPages) {
      const marks = marksOf(page).flat();
      expect(marks.length, page.slug).toBeGreaterThan(0);
      expect(marks.filter((mark) => !mark.title || !mark.body).map((mark) => mark.key), page.slug).toEqual([]);
      expect(new Set(marks.map((mark) => mark.key)).size, page.slug).toBe(marks.length);
    }
  });

  it("describes every part of the site somewhere", () => {
    const described = new Set(docsPages.flatMap((page) => [...marksOf(page).flat(), ...restOf(page)]).map((part) => part.key));
    expect(Object.keys(explanations).filter((key) => !described.has(key))).toEqual([]);
  });

  it("has its own address, title and description on every page, and lists them in the sitemap", () => {
    for (const field of ["slug", "title", "description"] as const) expect(new Set(docsPages.map((page) => page[field])).size).toBe(docsPages.length);
    expect(docsPages.filter((page) => page.description.length < 60 || page.description.length > 165).map((page) => page.slug)).toEqual([]);
    const urls = sitemap().map((entry) => new URL(entry.url).pathname);
    expect(docsPages.filter((page) => !urls.includes(docsHref(page.slug)))).toEqual([]);
  });

  it("uses plain punctuation", () => {
    expect(JSON.stringify(docsPages)).not.toMatch(/—|–/);
  });
});
