// Group codes come from the student's profile, never from community membership.
export function cohortCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[‐‑‒–—−]/gu, "-")
    .replace(/\s*-\s*/gu, "-")
    .replace(/\s+/gu, " ")
    .replace(/^(\p{L}+) ?(\d)/u, "$1-$2");
}
export const cohortRoute = (code: string) =>
  "cohort/" + encodeURIComponent(code);
