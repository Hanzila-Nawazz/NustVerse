import { allStaffPages, staffApi, type CatalogueRow, type CatalogueSection } from "@/lib/staffApi";
import { courseShort, courseText } from "@/lib/courseLabel";
import { disambiguateOptions, duplicateLabels, schoolCampusContext } from "@/lib/optionLabels";

export function catalogueLabel(row: CatalogueRow) {
  if ("domain" in row) return row.domain;
  if ("title" in row) return courseText(row);
  if ("course_code" in row) return [
    courseShort({ code: row.course_code, title: row.course_title }), row.term_season ? `${row.term_season} ${row.term_year}` : "Unknown term",
    row.instructor_name ?? "Unknown instructor",
  ].join(" · ");
  if ("season" in row) return `${row.season} ${row.year}`;
  if ("abbreviation" in row) return `${row.abbreviation} · ${row.name}`;
  if ("code" in row) return `${row.code} · ${row.name}`;
  return row.name;
}

export async function catalogueChoices(section: CatalogueSection, signal: AbortSignal, filters: Parameters<typeof staffApi.catalogue>[1] = {}) {
  const rows = await allStaffPages((page) => staffApi.catalogue(section, { ...filters, page, per_page: 100 }, signal));
  const options = rows.map((row) => ({ value: row.id, label: catalogueLabel(row), row }));
  // Repeated names (one programme name in several schools) get " · SCHOOL, campus".
  if (["programmes", "courses", "instructors"].includes(section) && duplicateLabels(options.map((item) => item.label)).size) {
    // Same visibility as the caller: moderators may not request inactive rows (403).
    const scope = { per_page: 100, include_inactive: filters.include_inactive };
    let lists;
    try {
      lists = await Promise.all([
        allStaffPages((page) => staffApi.catalogue("schools", { ...scope, page }, signal)),
        allStaffPages((page) => staffApi.catalogue("campuses", { ...scope, page }, signal)),
      ]);
    } catch (error) {
      if (signal.aborted) throw error;
      return options.map(({ value, label }) => ({ value, label }));
    }
    const [schools, campuses] = lists;
    return disambiguateOptions(options, ({ row }) => "school_id" in row
      ? schoolCampusContext(row as Parameters<typeof schoolCampusContext>[0], schools, campuses) : undefined)
      .map(({ value, label }) => ({ value, label }));
  }
  return options.map(({ value, label }) => ({ value, label }));
}

export const uuidPattern = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
