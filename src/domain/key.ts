export function makeReadableKey(
  prefix: string,
  summary: string,
  date = new Date(),
): string {
  const day = date.toISOString().slice(0, 10).replaceAll("-", "");
  const slug = summary
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");

  return `${prefix}-${day}-${slug || "untitled"}`;
}
