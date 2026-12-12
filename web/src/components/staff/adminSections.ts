const section = <K extends string>(key: K, label: string) => ({
  key, label, href: key === "overview" ? "/admin" : `/admin/${key}`,
});

export const adminSections = [
  section("overview", "Overview"),
  section("campuses", "Campuses"),
  section("schools", "Schools"),
  section("programmes", "Programmes"),
  section("courses", "Courses"),
  section("offerings", "Course offerings"),
  section("instructors", "Instructors"),
  section("terms", "Terms"),
  section("tags", "Tags"),
  section("resource-types", "Resource types"),
  section("domains", "Email domains"),
  section("users", "Users"),
  section("support", "Support requests"),
  section("escalated", "Escalated moderation"),
  section("hidden", "Hidden resources"),
  section("audit", "Audit logs"),
  section("settings", "Runtime settings"),
  section("no-result-queries", "No-result search queries"),
];

export type AdminSection = (typeof adminSections)[number]["key"];
