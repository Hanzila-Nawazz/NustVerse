import type { CatalogueRequestInput, Format, Offering, SearchResult, SearchSuggestion } from "./api-types";
import { termLabel } from "./archive";

export function suggestionHref(item: SearchSuggestion) {
  return item.kind === "course" ? `/courses/${item.id}` : `/browse?instructor=${item.id}`;
}

export function previewType(format?: Format) {
  if (format === "pdf") return "pdf";
  if (format === "png" || format === "jpg") return "image";
}

export function catalogueProposal(
  kind: CatalogueRequestInput["kind"] | "offering", name: string, code: string, details: string,
): CatalogueRequestInput {
  return {
    kind: kind === "offering" ? "instructor" : kind,
    proposed_name: name.trim(),
    proposed_code: kind === "course" ? code.trim() || undefined : undefined,
    details: kind === "offering" ? `Missing offering: ${details.trim()}` : details.trim() || undefined,
  };
}

export function groupCourseMaterials(offerings: Offering[], resources: SearchResult[]) {
  const terms = new Map<string, {
    label: string; instructors: Set<string>; types: Map<string, SearchResult[]>;
  }>();

  function group(id?: string, season?: string, year?: number) {
    const key = id ?? "";
    const found = terms.get(key);
    if (found) return found;
    const term = { label: termLabel(season, year), instructors: new Set<string>(), types: new Map<string, SearchResult[]>() };
    terms.set(key, term);
    return term;
  }

  for (const offering of offerings) {
    group(offering.term_id, offering.term_season, offering.term_year).instructors
      .add(offering.instructor_name ?? "Unknown instructor");
  }
  for (const item of resources) {
    const { types } = group(item.term_id, item.term_season, item.term_year);
    const groupItems = types.get(item.resource_type_name) ?? [];
    groupItems.push(item);
    types.set(item.resource_type_name, groupItems);
  }
  return [...terms.values()];
}
