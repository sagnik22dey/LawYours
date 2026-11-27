import { Fragment } from "react";

interface RichLegalTextProps {
  text: string;
  compact?: boolean;
}

function stripInternalChunkTags(raw: string): string {
  return raw.replace(/\s*\[chunk_\d+(?:\|doc_\d+)?\]/gi, "");
}

function renderInlineBold(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} style={{ color: "var(--navy)", fontWeight: 700 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} style={{ color: "var(--ink-muted)" }}>
          {part.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

/**
 * Renders structured legal briefs and AI responses with clean bold headings, field tags, and zero raw chunk IDs.
 */
export function RichLegalText({ text, compact = false }: RichLegalTextProps) {
  const cleaned = stripInternalChunkTags(text);
  const lines = cleaned.split("\n");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: compact ? "6px" : "8px",
        fontFamily: "var(--font-serif)",
        fontSize: compact ? "14px" : "15.5px",
        lineHeight: 1.65,
        color: "#16181d",
      }}
    >
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} style={{ height: compact ? "2px" : "4px" }} />;
        }

        const isMarkdownHeading = line.startsWith("#");
        const cleanHeading = line.replace(/^#+\s*/, "").replace(/\*\*/g, "");
        const isSectionHeader =
          isMarkdownHeading ||
          (/^\*\*[^*]+\*\*$/.test(line) && !line.includes(":")) ||
          /^(?:CASE BRIEF|I\.|II\.|III\.|IV\.|V\.|VI\.)\s+/i.test(cleanHeading);

        if (isSectionHeader) {
          return (
            <div
              key={idx}
              style={{
                fontWeight: 700,
                fontSize: cleanHeading.startsWith("CASE BRIEF") ? "17.5px" : compact ? "14.5px" : "15.5px",
                color: "var(--navy)",
                borderBottom: cleanHeading.startsWith("CASE BRIEF")
                  ? "2px solid var(--gold)"
                  : "1px solid var(--border)",
                paddingBottom: "4px",
                marginTop: idx === 0 ? 0 : compact ? "6px" : "10px",
                letterSpacing: "0.01em",
              }}
            >
              {cleanHeading}
            </div>
          );
        }

        if (line.startsWith("- ") || line.startsWith("• ")) {
          const itemText = line.slice(2).trim();
          return (
            <div key={idx} style={{ display: "flex", gap: "8px", paddingLeft: "8px", alignItems: "flex-start" }}>
              <span style={{ color: "var(--gold-dark)", fontWeight: 700, lineHeight: 1.55 }}>•</span>
              <div style={{ flex: 1 }}>{renderInlineBold(itemText)}</div>
            </div>
          );
        }

        return <div key={idx}>{renderInlineBold(line)}</div>;
      })}
    </div>
  );
}
