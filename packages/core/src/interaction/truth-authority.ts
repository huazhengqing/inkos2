export type TruthAuthority =
  | "direction"
  | "foundation"
  | "rules"
  | "runtime-truth"
  | "memory";

const NORMALIZED_TRUTH_FILES = new Set([
  "author_intent.md",
  "current_focus.md",
  "outline/story_frame.md",
  "outline/volume_map.md",
  "book_rules.md",
  "current_state.md",
  "pending_hooks.md",
  "chapter_summaries.md",
]);

export function normalizeTruthFileName(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const normalized = trimmed.endsWith(".md") ? trimmed : `${trimmed}.md`;
  if (!NORMALIZED_TRUTH_FILES.has(normalized)) {
    return normalized;
  }
  return normalized;
}

export function classifyTruthAuthority(fileName: string): TruthAuthority {
  const normalized = normalizeTruthFileName(fileName);
  if (/^design\/(world_bible|relationships|foreshadowing)\.md$/.test(normalized)
    || /^design\/world\/[^/\\]+\.md$/.test(normalized)
    || /^design\/volumes\/volume-\d{3}\.md$/.test(normalized)) {
    return "foundation";
  }
  switch (normalized) {
    case "author_intent.md":
    case "current_focus.md":
      return "direction";
    case "outline/story_frame.md":
    case "outline/volume_map.md":
      return "foundation";
    case "book_rules.md":
      return "rules";
    case "current_state.md":
    case "pending_hooks.md":
      return "runtime-truth";
    case "chapter_summaries.md":
    default:
      return "memory";
  }
}
