import type { AdminIconName } from "@/components/admin/AdminIcon";

export type AdminGroup = "overview" | "catalogue" | "people" | "moderation" | "settings";

const section = <K extends string>(key: K, label: string, group: AdminGroup, icon: AdminIconName) => ({
  key, label, group, icon, href: key === "overview" ? "/admin" : `/admin/${key}`,
});

export const adminSections = [
  section("overview", "Overview", "overview", "overview"),
  section("campuses", "Campuses", "catalogue", "campus"),
  section("schools", "Schools", "catalogue", "school"),
  section("programmes", "Programmes", "catalogue", "programme"),
  section("courses", "Courses", "catalogue", "course"),
  section("offerings", "Course offerings", "catalogue", "offering"),
  section("instructors", "Instructors", "catalogue", "instructor"),
  section("terms", "Terms", "catalogue", "term"),
  section("tags", "Tags", "catalogue", "tag"),
  section("resource-types", "Resource types", "catalogue", "type"),
  section("domains", "Email domains", "catalogue", "domain"),
  section("users", "Users", "people", "users"),
  section("roles", "Roles", "people", "role"),
  section("support", "Support requests", "people", "support"),
  section("suspensions", "Suspension requests", "people", "lock"),
  section("escalated", "Escalated moderation", "moderation", "moderation"),
  section("hidden", "Hidden and archived", "moderation", "hidden"),
  section("settings", "Runtime settings", "settings", "settings"),
  section("audit", "Audit logs", "settings", "audit"),
  section("no-result-queries", "No-result search queries", "settings", "search"),
];

export type AdminSection = (typeof adminSections)[number]["key"];

export const adminGroups: { key: AdminGroup; label: string; icon: AdminIconName }[] = [
  { key: "overview", label: "Overview", icon: "overview" },
  { key: "catalogue", label: "Catalogue", icon: "catalogue" },
  { key: "people", label: "People", icon: "users" },
  { key: "moderation", label: "Moderation", icon: "moderation" },
  { key: "settings", label: "Settings", icon: "settings" },
];

/** Links shown in a group's tab row that live outside /admin. */
export const groupExtras: Partial<Record<AdminGroup, { href: string; label: string; icon: AdminIconName }[]>> = {
  moderation: [
    { href: "/review/catalogue", label: "Catalogue requests", icon: "inbox" },
    { href: "/review/accounts", label: "Flagged accounts", icon: "users" },
  ],
};
