import type { DashboardStats } from "@/lib/api-types";

// Sample week shown only on a local dev server whose API lacks /me/dashboard-stats.
function sampleWeek(): DashboardStats {
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const day = (offset: number) => { const d = new Date(start); d.setDate(start.getDate() + offset); return d; };
  const newFiles = [2, 5, 1, 7, 3, 0, 1];
  const downloads = [3, 1, 4, 6, 2, 0, 0];
  const bookmarks = [1, 0, 2, 1, 1, 0, 0];
  const actions = [5, 2, 7, 9, 4, 0, 1];
  const busyHours = [9, 10, 11, 14, 15, 16, 20, 21, 22];
  const grid = newFiles.map((count, d) => {
    const hours = Array<number>(24).fill(0);
    for (let i = 0; i < count * 2; i += 1) hours[busyHours[(d * 3 + i * 5) % busyHours.length]] += 1;
    return hours;
  });
  const pool: [string, string, string][] = [
    ["Final Examination", "CS-212", "Past paper"], ["Trees and Heaps", "CS-212", "Slides"],
    ["Lab 6: Hash Tables", "CS-212", "Lab manual"], ["Midterm Examination", "MATH-121", "Past paper"],
    ["Lecture 9 notes", "PHY-102", "Lecture notes"], ["Quiz 3 with solutions", "CS-212", "Quiz"],
    ["Assignment 2", "HU-107", "Assignment"], ["Lab 4 manual", "PHY-102", "Lab manual"],
  ];
  // Newest first: walk back from today, giving each day up to its count of files.
  const todayIndex = (today.getDay() + 6) % 7;
  const files: { title: string; course_code: string; resource_type_name: string; at: Date }[] = [];
  for (let d = todayIndex; d >= 0 && files.length < 8; d -= 1) {
    for (let k = 0; k < newFiles[d] && files.length < 8; k += 1) {
      const [title, course_code, resource_type_name] = pool[files.length];
      const at = day(d);
      at.setHours(17 - k * 3, 20, 0, 0);
      files.push({ title, course_code, resource_type_name, at });
    }
  }
  return {
    timezone: "Asia/Karachi",
    week_start: iso(start),
    today: iso(today),
    days: newFiles.map((n, i) => ({ date: iso(day(i)), new_files: n, downloads: downloads[i], bookmarks: bookmarks[i], actions: actions[i] })),
    previous_week: { new_files: 12, downloads: 11, bookmarks: 3, actions: 20 },
    new_files_by_hour: grid,
    new_files: files.map((file, i) => ({
      resource_id: `sample-${i}`, title: file.title, course_code: file.course_code,
      resource_type_name: file.resource_type_name, published_at: file.at.toISOString(),
    })),
    uploads: { published: 6, in_review: 2, changes_requested: 1, total: 9 },
    followed_courses: 4,
    streak_days: 5,
  };
}

export const sampleStats = sampleWeek;
