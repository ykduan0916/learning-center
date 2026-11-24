/** Stable anchors within a fixed teaching version; no user data or progress. */
export function lessonSections(source: string) {
  const parts = source.replace(/^# .*\r?\n/, "").split(/^## /m);
  return {
    intro: parts[0].trim(),
    chapters: parts.slice(1).map((part, index) => {
      const end = part.indexOf("\n");
      return {
        id: `chapter-${index + 1}`,
        title: (end < 0 ? part : part.slice(0, end)).trim(),
        body: end < 0 ? "" : part.slice(end + 1).trim(),
      };
    }),
  };
}
