import type { ReactNode } from "react";
import { highlightMatch } from "@/lib/highlight";
import { cn } from "@/lib/utils";

/** Plain text for previews / clamps — drops Discord markdown markers. */
export function stripDiscordMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderInline(text: string, highlight?: string | null): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  const pushPlain = (s: string) => {
    if (!s) return;
    parts.push(<span key={`t-${key++}`}>{highlightMatch(s, highlight)}</span>);
  };
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      pushPlain(text.slice(last, m.index));
    }
    const token = m[0];
    if (token.startsWith("**") || token.startsWith("__")) {
      parts.push(
        <strong key={key++} className="font-medium text-foreground">
          {highlightMatch(token.slice(2, -2), highlight)}
        </strong>
      );
    } else {
      parts.push(
        <code key={key++} className="rounded bg-muted/60 px-1 py-0.5 text-[0.9em] text-amber">
          {highlightMatch(token.slice(1, -1), highlight)}
        </code>
      );
    }
    last = m.index + token.length;
  }
  if (last < text.length) {
    pushPlain(text.slice(last));
  }
  return parts;
}

/**
 * Renders Discord-oriented digest / reply text for the web.
 * Full-line **headings** become section titles; inline **bold** and `code` compile.
 * Optional `highlight` marks search matches (falaktulsi.com phrase style).
 */
export function DiscordText({
  text,
  className,
  highlight,
}: {
  text: string;
  className?: string;
  highlight?: string | null;
}) {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        const headingOnly = block.match(/^\*\*(.+)\*\*$/);
        if (headingOnly) {
          const level = i === 0 ? "h2" : "h3";
          const Tag = level;
          return (
            <Tag
              key={i}
              className={
                level === "h2"
                  ? "font-display text-xl tracking-tight text-foreground"
                  : "text-sm font-medium text-amber"
              }
            >
              {highlightMatch(headingOnly[1], highlight)}
            </Tag>
          );
        }

        const firstHeading = lines[0].match(/^\*\*(.+)\*\*$/);
        if (firstHeading) {
          const rest = lines.slice(1).join("\n").trim();
          return (
            <div key={i} className="flex flex-col gap-1">
              <h3 className="text-sm font-medium text-amber">
                {highlightMatch(firstHeading[1], highlight)}
              </h3>
              {rest ? (
                <p className="whitespace-pre-wrap text-foreground/90">
                  {renderInline(rest, highlight)}
                </p>
              ) : null}
            </div>
          );
        }

        return (
          <p key={i} className="whitespace-pre-wrap text-foreground/90">
            {renderInline(block, highlight)}
          </p>
        );
      })}
    </div>
  );
}
