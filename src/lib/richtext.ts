export type RunStyle = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  highlight?: boolean;
};

export type DraftRun = RunStyle & {
  text: string;
  kind: "text" | "token";
};

export const MARKERS = {
  bold: "**",
  italic: "*",
  underline: "__",
  highlight: "==",
} as const;

export type MarkerKind = keyof typeof MARKERS;

export const MARKER_ORDER: MarkerKind[] = ["bold", "italic", "underline", "highlight"];

export type RichSegment = {
  text: string;
  kind: "text" | "token";
  style: RunStyle;
  open: string;
  close: string;
};

const SEG_RE = /(\{\{[a-zA-Z0-9_]+\}\})|(\*\*[^*]+\*\*)|(==[^=]+==)|(__[^_]+__)|(\*[^*\s][^*]*\*)/g;

/**
 * Splits one draft line into segments that KEEP their delimiter text, so the same parse can
 * render either a clean document or a marker-visible editing view.
 */
export function splitRichSegments(line: string): RichSegment[] {
  const out: RichSegment[] = [];
  const plain: RichSegment = { text: "", kind: "text", style: {}, open: "", close: "" };
  let match = SEG_RE.exec(line);
  let cursor = 0;

  while (match !== null) {
    if (match.index > cursor) {
      plain.text += line.slice(cursor, match.index);
    }
    if (plain.text) {
      out.push({ ...plain });
      plain.text = "";
    }
    const raw = match[0];
    if (match[1]) {
      out.push({ text: raw, kind: "token", style: {}, open: "", close: "" });
    } else if (match[2]) {
      out.push({ text: raw.slice(2, -2), kind: "text", style: { bold: true }, open: "**", close: "**" });
    } else if (match[3]) {
      out.push({ text: raw.slice(2, -2), kind: "text", style: { highlight: true }, open: "==", close: "==" });
    } else if (match[4]) {
      out.push({ text: raw.slice(2, -2), kind: "text", style: { underline: true }, open: "__", close: "__" });
    } else {
      out.push({ text: raw.slice(1, -1), kind: "text", style: { italic: true }, open: "*", close: "*" });
    }
    cursor = match.index + raw.length;
    match = SEG_RE.exec(line);
  }

  plain.text += line.slice(cursor);
  if (plain.text) {
    out.push({ ...plain });
  }
  if (out.length === 0) {
    out.push({ text: line, kind: "text", style: {}, open: "", close: "" });
  }
  return out;
}

/**
 * Splits one draft line into styled runs, honouring **bold**, *italic*, __underline__,
 * ==highlight== and unresolved {{placeholder}} tokens. An unbalanced marker is emitted
 * literally so the document never loses text.
 */
export function parseLineRuns(line: string): DraftRun[] {
  return splitRichSegments(line).map((s) => ({ text: s.text, kind: s.kind, ...s.style }));
}

/**
 * Toggles a marker around the current selection. Returns the new text and the caret range
 * to restore. Wrapping expands to the whole existing marked span so a second click unwraps it.
 */
export function toggleMarker(
  text: string,
  kind: MarkerKind,
  start: number,
  end: number,
): { text: string; start: number; end: number } {
  const marker = MARKERS[kind];
  const len = marker.length;

  const before = text.slice(Math.max(0, start - len), start);
  const after = text.slice(end, end + len);
  if (before === marker && after === marker && start > 0) {
    const unwrapped = text.slice(0, start - len) + text.slice(start, end) + text.slice(end + len);
    return { text: unwrapped, start: start - len, end: end - len };
  }

  const sel = text.slice(start, end);
  if (sel.length >= len * 2 && sel.startsWith(marker) && sel.endsWith(marker)) {
    const inner = sel.slice(len, sel.length - len);
    const unwrapped = text.slice(0, start) + inner + text.slice(end);
    return { text: unwrapped, start, end: start + inner.length };
  }

  const wrapped = text.slice(0, start) + marker + sel + marker + text.slice(end);
  return { text: wrapped, start: start + len, end: start + len + sel.length };
}

/** Applies or removes a marker for a whole line range, used by the line-targeted buttons. */
export function toggleMarkerAcrossLines(
  text: string,
  kind: MarkerKind,
  startLine: number,
  endLine: number,
): string {
  const marker = MARKERS[kind];
  const lines = text.split("\n");
  const target = lines.slice(startLine, endLine + 1);
  const allHave = target.every((l) => l.trim().startsWith(marker) && l.trim().endsWith(marker) && l.trim().length > marker.length * 2);
  return lines
    .map((line, i) => {
      if (i < startLine || i > endLine || !line.trim()) {
        return line;
      }
      if (allHave) {
        const trimmedStart = line.slice(0, line.length - line.trimStart().length);
        const trimmedEnd = line.slice(line.trimEnd().length);
        return trimmedStart + line.trim().slice(marker.length, -marker.length) + trimmedEnd;
      }
      const lead = line.slice(0, line.length - line.trimStart().length);
      const trail = line.slice(line.trimEnd().length);
      return `${lead}${marker}${line.trim()}${marker}${trail}`;
    })
    .join("\n");
}

export type DocStats = { words: number; chars: number; lines: number; paras: number };

export function docStats(text: string): DocStats {
  const words = text.trim() ? text.trim().split(/\s+/).filter((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length > 0).length : 0;
  return {
    words,
    chars: text.length,
    lines: text ? text.split("\n").length : 1,
    paras: text.split(/\n\s*\n/).filter((p) => p.trim()).length,
  };
}

/** Strips markers so counts and previews reflect the printed document, not the syntax. */
export function stripMarkers(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\s][^*]*)\*/g, "$1");
}
