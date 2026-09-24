import type { ReactNode } from "react";

/** Same highlight treatment as falaktulsi.com ProjectCard / Blog. */
const HIGHLIGHT_CLASS = "bg-yellow-400/70 font-bold text-foreground";

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Window text around the first query match so truncated previews still show the hit.
 * Ported from falaktulsi.com ProjectCard.buildExcerpt.
 */
export function buildExcerpt(text: string, search: string, limit: number): string {
  const trimmedSearch = search.trim();
  if (!trimmedSearch || text.length <= limit) {
    return text.length > limit ? `${text.slice(0, limit)}...` : text;
  }

  const lowerText = text.toLowerCase();
  const lowerSearch = trimmedSearch.toLowerCase();
  const matchIndex = lowerText.indexOf(lowerSearch);

  if (matchIndex === -1) {
    return text.length > limit ? `${text.slice(0, limit)}...` : text;
  }

  const windowSize = Math.max(limit, trimmedSearch.length + 24);
  const halfWindow = Math.floor(windowSize / 2);

  let start = Math.max(0, matchIndex - halfWindow);
  let end = Math.min(text.length, matchIndex + trimmedSearch.length + halfWindow);

  while (start > 0 && !/\s/.test(text[start - 1]!)) {
    start -= 1;
  }

  while (end < text.length && !/\s/.test(text[end]!)) {
    end += 1;
  }

  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";

  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

/**
 * Phrase highlight with optional char limit (truncates after matches).
 * Ported from falaktulsi.com ProjectCard.highlightMatch.
 */
export function highlightMatch(
  text: string,
  query?: string | null,
  limit?: number
): ReactNode {
  const safeText = text || "";
  const trimmedQuery = query?.trim();

  if (!trimmedQuery) {
    if (limit && safeText.length > limit) {
      return safeText.slice(0, limit) + "...";
    }
    return safeText;
  }

  const escapedQuery = escapeRegExp(trimmedQuery);
  const regex = new RegExp(`(${escapedQuery})`, "gi");
  const parts = safeText.split(regex);
  const matchRegex = new RegExp(`^(${escapedQuery})$`, "i");

  if (!limit || safeText.length <= limit) {
    return parts.map((part, i) =>
      matchRegex.test(part) ? (
        <span key={i} className={HIGHLIGHT_CLASS}>
          {part}
        </span>
      ) : (
        part
      )
    );
  }

  let charCount = 0;
  const result: ReactNode[] = [];
  let truncated = false;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;

    const isMatch = matchRegex.test(part);

    if (charCount >= limit) {
      truncated = true;
      break;
    }

    if (isMatch) {
      result.push(
        <span key={i} className={HIGHLIGHT_CLASS}>
          {part}
        </span>
      );
      charCount += part.length;
    } else if (charCount + part.length > limit) {
      result.push(part.slice(0, limit - charCount));
      charCount = limit;
      truncated = true;
      break;
    } else {
      result.push(part);
      charCount += part.length;
    }
  }

  if (truncated) {
    result.push("...");
  }

  return result;
}

/** Preview: excerpt centered on match when searching, then highlight. */
export function highlightPreview(
  text: string,
  query: string | null | undefined,
  limit = 160
): ReactNode {
  const trimmed = query?.trim();
  if (!trimmed) {
    return highlightMatch(text, undefined, limit);
  }
  return highlightMatch(buildExcerpt(text, trimmed, limit), trimmed);
}

/** @deprecated use highlightMatch — kept for call-site renames */
export function highlightText(
  text: string,
  query: string | null | undefined
): ReactNode {
  return highlightMatch(text, query);
}
