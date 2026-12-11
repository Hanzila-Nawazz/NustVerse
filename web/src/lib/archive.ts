export type Campus =
  | "H-12 Islamabad"
  | "Islamabad (E&ME)"
  | "Karachi"
  | "Quetta"
  | "Risalpur";

export type School = "SEECS" | "NBS" | "SADA" | "SMME" | "SCEE" | "SNS";

export type Term = "Fall 2026" | "Spring 2026" | "Fall 2025" | "Spring 2025";

export type MaterialType =
  | "Past Paper"
  | "Lecture Slides"
  | "Lab Manual"
  | "Notes"
  | "Assignment";

export type ResourceFormat = "PDF" | "DOCX" | "PPTX" | "ZIP";

export type SortKey = "newest" | "helpful" | "course";

export type UploadStatus = "PUBLISHED" | "IN REVIEW" | "REJECTED";

export type Resource = {
  slug: string;
  title: string;
  courseCode: string;
  courseTitle: string;
  campus: Campus;
  school: School;
  term: Term;
  type: MaterialType;
  format: ResourceFormat;
  sizeMB: number;
  instructor: string;
  uploaderBatch: string;
  uploadedAt: string;
  helpful: number;
  description: string;
  sha256: string;
  scanStatus: "PASSED" | "PENDING";
  revisionDate: string;
};

export const PAGE_SIZE = 20;

export const resources: Resource[] = [
  {
    slug: "cs344-final-fall26",
    title: "Operating Systems final exam, Fall 2026",
    courseCode: "CS-344",
    courseTitle: "Operating Systems",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Fall 2026",
    type: "Past Paper",
    format: "PDF",
    sizeMB: 2.4,
    instructor: "Dr. Sana Tariq",
    uploaderBatch: "BESE-14A",
    uploadedAt: "2026-12-02",
    helpful: 18,
    description:
      "Complete final paper with scheduling, virtual memory, file systems, and synchronization questions. The uploaded copy includes the official marks distribution from the course outline.",
    sha256: "3f9c2a1e7b4d8f6a0c5e9b2d7f1a8c4e6b3d9f0a2c7e5b1d8f4a6c9e2b7d3f1a",
    scanStatus: "PASSED",
    revisionDate: "2026-12-03",
  },
  {
    slug: "cs344-lab-manual-spring26",
    title: "Operating Systems lab manual with Linux exercises",
    courseCode: "CS-344",
    courseTitle: "Operating Systems",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Spring 2026",
    type: "Lab Manual",
    format: "PDF",
    sizeMB: 8.1,
    instructor: "Dr. Sana Tariq",
    uploaderBatch: "BESE-15A",
    uploadedAt: "2026-06-18",
    helpful: 41,
    description:
      "Twelve lab exercises covering process control, pipes, signals, threading, and a final shell project. Commands and expected output are included for every task.",
    sha256: "8b1d5c3a9e7f2b6d0c4a8e1f5b9d3c7a2e6f0b4d8c1a5e9f3b7d2c6a0e4f8b1d",
    scanStatus: "PASSED",
    revisionDate: "2026-06-20",
  },
  {
    slug: "se315-slides-fall26",
    title: "Software Design and Architecture, complete slide deck",
    courseCode: "SE-315",
    courseTitle: "Software Design and Architecture",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Fall 2026",
    type: "Lecture Slides",
    format: "PPTX",
    sizeMB: 12.6,
    instructor: "Dr. Hamza Raza",
    uploaderBatch: "BESE-14B",
    uploadedAt: "2026-11-28",
    helpful: 33,
    description:
      "All lecture slides from weeks 1 to 16, including architectural styles, quality attributes, ATAM, and the case studies used for the final presentation.",
    sha256: "d2f6b8a4c0e5d9f3a7b1c5e9d2f6a0b4c8e1d5f9a3b7c2e6d0f4a8b1c5e9d3f7",
    scanStatus: "PASSED",
    revisionDate: "2026-11-30",
  },
  {
    slug: "cs212-paper-spring26",
    title: "Object Oriented Programming midterm, Spring 2026",
    courseCode: "CS-212",
    courseTitle: "Object Oriented Programming",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Spring 2026",
    type: "Past Paper",
    format: "PDF",
    sizeMB: 1.8,
    instructor: "Dr. Mariam Qureshi",
    uploaderBatch: "BESE-15B",
    uploadedAt: "2026-05-04",
    helpful: 27,
    description:
      "Midterm paper with inheritance, polymorphism, interfaces, and exception handling questions. Includes the code snippets used in the practical section.",
    sha256: "a7c3e9b5d1f8a2c6e0b4d8f3a7c1e5b9d2f6a0c4e8b1d5f9a3c7e2b6d0f4a8c1",
    scanStatus: "PASSED",
    revisionDate: "2026-05-05",
  },
  {
    slug: "math101-notes-fall25",
    title: "Calculus and Analytical Geometry, annotated notes",
    courseCode: "MATH-101",
    courseTitle: "Calculus and Analytical Geometry",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Fall 2025",
    type: "Notes",
    format: "PDF",
    sizeMB: 5.2,
    instructor: "Dr. Usman Ali",
    uploaderBatch: "BESE-14A",
    uploadedAt: "2025-12-20",
    helpful: 56,
    description:
      "Handwritten notes with worked examples for limits, derivatives, integration techniques, sequences, and series. Important quiz questions are marked in the margin.",
    sha256: "c4e8b2d6f0a3c7e1b5d9f2a6c0e4b8d1f5a9c3e7b2d6f0a4c8e1b5d9f3a7c2e6",
    scanStatus: "PASSED",
    revisionDate: "2025-12-22",
  },
  {
    slug: "cs330-assignment-spring26",
    title: "Data Structures assignment 2 with test cases",
    courseCode: "CS-330",
    courseTitle: "Data Structures",
    campus: "H-12 Islamabad",
    school: "SEECS",
    term: "Spring 2026",
    type: "Assignment",
    format: "ZIP",
    sizeMB: 3.4,
    instructor: "Dr. Faisal Mehmood",
    uploaderBatch: "BESE-15A",
    uploadedAt: "2026-04-12",
    helpful: 12,
    description:
      "Assignment statement, starter files, and the public test cases for the balanced tree and graph traversal tasks. The archive includes a short README.",
    sha256: "f1a5c9e3b7d2f6a0c4e8b1d5f9a3c7e2b6d0f4a8c1e5b9d3f7a2c6e0b4d8f1a5",
    scanStatus: "PASSED",
    revisionDate: "2026-04-13",
  },
  {
    slug: "fin201-paper-fall25",
    title: "Financial Accounting final paper, Fall 2025",
    courseCode: "FIN-201",
    courseTitle: "Financial Accounting",
    campus: "H-12 Islamabad",
    school: "NBS",
    term: "Fall 2025",
    type: "Past Paper",
    format: "PDF",
    sizeMB: 2.0,
    instructor: "Mr. Bilal Ahmed",
    uploaderBatch: "BBA-14A",
    uploadedAt: "2025-12-18",
    helpful: 21,
    description:
      "Final paper covering journal entries, trial balances, depreciation, and cash flow statements. Useful for NBS students preparing for the repeat paper.",
    sha256: "b6d0f4a8c2e6b1d5f9a3c7e2b6d0f4a8c1e5b9d3f7a2c6e0b4d8f1a5c9e3b7d2",
    scanStatus: "PASSED",
    revisionDate: "2025-12-19",
  },
  {
    slug: "ds201-brief-spring26",
    title: "Design Studio 2 project brief and rubric",
    courseCode: "DS-201",
    courseTitle: "Design Studio 2",
    campus: "H-12 Islamabad",
    school: "SADA",
    term: "Spring 2026",
    type: "Assignment",
    format: "PDF",
    sizeMB: 6.8,
    instructor: "Ms. Zara Sheikh",
    uploaderBatch: "BDA-15A",
    uploadedAt: "2026-03-26",
    helpful: 9,
    description:
      "Studio brief for the community centre project, including site analysis requirements, deliverable list, and the jury rubric used at the final review.",
    sha256: "e3b7d2f6a0c4e8b1d5f9a3c7e2b6d0f4a8c1e5b9d3f7a2c6e0b4d8f1a5c9e3b7",
    scanStatus: "PASSED",
    revisionDate: "2026-03-28",
  },
];

export type ResourceFilters = {
  q?: string;
  campus?: string[];
  school?: string[];
  course?: string[];
  term?: string[];
  type?: string[];
};

function includesValue(selected: string[] | undefined, value: string) {
  return !selected || selected.length === 0 || selected.includes(value);
}

export function filterResources(
  list: Resource[],
  filters: ResourceFilters,
): Resource[] {
  const q = filters.q?.trim().toLowerCase() ?? "";

  return list.filter((resource) => {
    if (!includesValue(filters.campus, resource.campus)) return false;
    if (!includesValue(filters.school, resource.school)) return false;
    if (!includesValue(filters.course, resource.courseCode)) return false;
    if (!includesValue(filters.term, resource.term)) return false;
    if (!includesValue(filters.type, resource.type)) return false;

    if (!q) return true;

    return [
      resource.courseCode,
      resource.courseTitle,
      resource.title,
      resource.instructor,
      resource.term,
      resource.school,
      resource.type,
    ]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

export function sortResources(list: Resource[], sort: SortKey): Resource[] {
  const sorted = [...list];

  if (sort === "helpful") {
    return sorted.sort((a, b) => b.helpful - a.helpful);
  }

  if (sort === "course") {
    return sorted.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  }

  return sorted.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function isSortKey(value: string): value is SortKey {
  return value === "newest" || value === "helpful" || value === "course";
}

const unique = (values: string[]) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

export const filterOptions = {
  campus: unique(resources.map((resource) => resource.campus)),
  school: unique(resources.map((resource) => resource.school)),
  course: unique(resources.map((resource) => resource.courseCode)),
  term: [
    "Fall 2026",
    "Spring 2026",
    "Fall 2025",
    "Spring 2025",
  ] as Term[],
  type: unique(resources.map((resource) => resource.type)),
};

export function findResource(slug: string) {
  return resources.find((resource) => resource.slug === slug);
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

export const studentProfile = {
  fullName: "Ayesha Khan",
  email: "ayesha.khan@seecs.edu.pk",
  cmsId: "412345",
  batch: "BESE-15A",
  campus: "H-12 Islamabad" as Campus,
  school: "SEECS" as School,
  department: "Computer Science",
} as const;

export const bookmarkedSlugs = [
  "cs344-final-fall26",
  "se315-slides-fall26",
  "math101-notes-fall25",
] as const;

export type UserUpload = {
  id: string;
  title: string;
  courseCode: string;
  term: Term;
  type: MaterialType;
  submittedAt: string;
  status: UploadStatus;
  feedback?: string;
};

export const userUploads: UserUpload[] = [
  {
    id: "NV-2026-0142",
    title: "Operating Systems lab manual with Linux exercises",
    courseCode: "CS-344",
    term: "Spring 2026",
    type: "Lab Manual",
    submittedAt: "2026-06-18",
    status: "PUBLISHED",
  },
  {
    id: "NV-2026-0388",
    title: "Software Design and Architecture, midterm slides",
    courseCode: "SE-315",
    term: "Fall 2026",
    type: "Lecture Slides",
    submittedAt: "2026-11-29",
    status: "IN REVIEW",
  },
  {
    id: "NV-2026-0211",
    title: "Data Structures assignment 1 solutions",
    courseCode: "CS-330",
    term: "Spring 2026",
    type: "Assignment",
    submittedAt: "2026-04-02",
    status: "REJECTED",
    feedback:
      "The upload contains a full solution set shared without instructor permission. Please upload the assignment statement and your own notes instead.",
  },
];

export const courseCodes = unique(resources.map((resource) => resource.courseCode));
