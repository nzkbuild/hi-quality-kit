/** URL slug: lowercase words joined by single dashes. */
export function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, "-");
}
