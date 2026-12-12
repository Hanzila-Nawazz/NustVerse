import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { explanations } from "../src/lib/explain";

const source = readdirSync("src/components", { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => readFileSync(join("src/components", name), "utf8")).join("\n");
// explain="key", data-explain="key", explain: "key", and either side of a ternary.
const attributes = [...source.matchAll(/\bexplain(?:=\{?|: )((?:"[^"]*"|[^"}\n]){1,160}?)(?=[}>\s,]*(?:[\n>,}]|\s[a-zA-Z-]+=))/g)].map((match) => match[1]);
const used = new Set(attributes.flatMap((text) => [...text.matchAll(/"([a-zA-Z/][\w./-]*\.[\w./-]+)"/g)].map((match) => match[1])));
// Keys built from a value, such as `nav.${item.href}`: the fixed part in front.
const prefixes = [...source.matchAll(/explain(?:=\{|: )`([\w./-]+)\$\{/g)].map((match) => match[1]);

describe("focus mode texts", () => {
  it("has a text for every key the pages use", () => {
    expect([...used].filter((key) => !explanations[key])).toEqual([]);
    expect(prefixes.filter((prefix) => !Object.keys(explanations).some((key) => key.startsWith(prefix)))).toEqual([]);
  });

  it("uses every text", () => {
    expect(Object.keys(explanations).filter((key) => !used.has(key) && !prefixes.some((prefix) => key.startsWith(prefix)))).toEqual([]);
  });

  it("explains in a few plain sentences", () => {
    const wrong = Object.entries(explanations).filter(([, { title, body }]) =>
      !title || title.length > 48 || body.length < 70 || body.length > 330 || !/[.!?]$/.test(body) || /—|–/.test(title + body));
    expect(wrong.map(([key, { body }]) => `${key}: ${body.length}`)).toEqual([]);
  });
});
