import type { School } from "./api-types";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksLikeId(value: string) {
  return uuidPattern.test(value);
}

/**
 * Resolves a `school` URL value to a school id. Links may carry an id (old links,
 * possibly from another database) or an abbreviation such as SEECS, in any case.
 * An abbreviation shared by several schools only resolves when `campus` narrows it
 * to one. Returns undefined when nothing matches.
 */
export function resolveSchool(value: string, schools: School[], campus?: string): string | undefined {
  const byId = schools.find((school) => school.id === value);
  if (byId) return byId.id;
  const wanted = value.trim().toLowerCase();
  if (!wanted) return undefined;
  let hits = schools.filter((school) => school.abbreviation.toLowerCase() === wanted);
  if (hits.length > 1 && campus) hits = hits.filter((school) => school.campus_id === campus);
  return hits.length === 1 ? hits[0].id : undefined;
}
