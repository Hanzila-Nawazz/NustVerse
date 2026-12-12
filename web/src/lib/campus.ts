// Short campus names for compact menus, derived from the catalogue name so new
// campuses need no code change. Examples:
//   "NUST H-12"                                            -> "H-12"
//   "NUST Pakistan Navy Engineering College Campus"        -> "PNEC Campus"
//   "NUST College of Electrical and Mechanical Engineering Campus" -> "CEME Campus"
//   "NUST NIPCONS Rawalpindi Campus"                       -> "NIPCONS Campus"
//   "NUST Rawalpindi Cantonment Campus"                    -> "Rawalpindi Cantonment"
//   "NUST Balochistan Campus"                              -> "Balochistan Campus"

const minor = new Set(["of", "and", "the", "for", "&"]);

export function shortCampusName(name: string) {
  const plain = name.trim().replace(/^NUST\s+/i, "");
  const match = /^(.*)\s+Campus$/i.exec(plain);
  if (!match) return plain || name;
  const words = match[1].split(/\s+/).filter(Boolean);
  const caps = words.find((word) => word.length >= 3 && /^[A-Z0-9-]+$/.test(word));
  if (caps) return `${caps} Campus`;
  if (words.length >= 3) {
    const acronym = words.filter((word) => !minor.has(word.toLowerCase())).map((word) => word[0].toUpperCase()).join("");
    return `${acronym} Campus`;
  }
  return words.length === 1 ? `${words[0]} Campus` : words.join(" ");
}
