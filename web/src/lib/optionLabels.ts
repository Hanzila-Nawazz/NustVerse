import { shortCampusName } from "./campus";

// Catalogue lists repeat names across schools and campuses: "BE Civil Engineering"
// exists three times. Filter and form menus append " · <school abbreviation>, <short
// campus>" to every option whose label is shared, and leave unique labels unchanged.

export type ContextSource = { school_id?: string; school_abbreviation?: string; campus_id?: string };
export type SchoolRef = { id: string; abbreviation: string; campus_id: string };
export type CampusRef = { id: string; name: string };

/** "SCEE, H-12" for a programme or course row, from its own fields or the school and campus lists. */
export function schoolCampusContext(row: ContextSource, schools: SchoolRef[] = [], campuses: CampusRef[] = []) {
  const school = row.school_id ? schools.find((item) => item.id === row.school_id) : undefined;
  const abbreviation = row.school_abbreviation ?? school?.abbreviation;
  const campusId = row.campus_id ?? school?.campus_id;
  const campus = campusId ? campuses.find((item) => item.id === campusId) : undefined;
  return [abbreviation, campus ? shortCampusName(campus.name) : undefined].filter(Boolean).join(", ");
}

/** Labels that appear on two or more items. */
export function duplicateLabels(labels: string[]) {
  const seen = new Map<string, number>();
  for (const label of labels) {
    const key = label.trim().toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, count]) => count > 1).map(([key]) => key));
}

/**
 * Appends " · <context>" to every label shared by 2+ items. The order and all other
 * fields stay as they are. Items whose context is empty keep their label.
 */
export function disambiguate<T>(items: T[], getLabel: (item: T) => string, setLabel: (item: T, label: string) => T,
  context: (item: T) => string | undefined): T[] {
  const shared = duplicateLabels(items.map(getLabel));
  if (!shared.size) return items;
  return items.map((item) => {
    const label = getLabel(item);
    if (!shared.has(label.trim().toLowerCase())) return item;
    const extra = context(item);
    return extra ? setLabel(item, `${label} · ${extra}`) : item;
  });
}

/** Shortcut for { value, label } menu options. */
export function disambiguateOptions<T extends { label: string }>(items: T[], context: (item: T) => string | undefined) {
  return disambiguate(items, (item) => item.label, (item, label) => ({ ...item, label }), context);
}

/** Shortcut for { id, name } catalogue options. */
export function disambiguateNames<T extends { name: string }>(items: T[], context: (item: T) => string | undefined) {
  return disambiguate(items, (item) => item.name, (item, name) => ({ ...item, name }), context);
}
