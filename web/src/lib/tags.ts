// Student tags typed on the upload form. The API (POST /tags) stores the same
// normalised form and returns an existing tag when the name is already taken.

export const MAX_TAGS = 5;
export const TAG_MIN = 2;
export const TAG_MAX = 24;

/** Lowercase letters, digits, hyphen and single spaces; anything else becomes a space. */
export function normaliseTag(raw: string) {
  return raw.toLowerCase().replace(/[^a-z0-9 -]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Error text for a normalised tag name, or undefined when it is usable. */
export function tagProblem(name: string) {
  if (name.length < TAG_MIN || name.length > TAG_MAX) return `Use ${TAG_MIN} to ${TAG_MAX} characters.`;
  if (!/[a-z0-9]/.test(name)) return "Use at least one letter or digit.";
  return undefined;
}

/** Splits typed text on commas into normalised names, dropping empties and repeats. */
export function splitTags(raw: string) {
  return [...new Set(raw.split(",").map(normaliseTag).filter(Boolean))];
}
