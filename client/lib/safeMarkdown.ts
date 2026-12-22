export type MarkdownSegment =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "strike"; value: string }
  | { type: "code"; value: string }
  | { type: "codeblock"; value: string; lang?: string };

const INLINE_TOKEN_RE = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g;
const FENCED_BLOCK_RE = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;

function parseInlineSegments(input: string): MarkdownSegment[] {
  const out: MarkdownSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_TOKEN_RE.lastIndex = 0;

  while ((match = INLINE_TOKEN_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out.push({ type: "text", value: input.slice(lastIndex, match.index) });
    }
    const token = match[0];
    const inner = token.slice(1, -1);
    if (token.startsWith("*")) {
      out.push({ type: "bold", value: inner });
    } else if (token.startsWith("_")) {
      out.push({ type: "italic", value: inner });
    } else if (token.startsWith("~")) {
      out.push({ type: "strike", value: inner });
    } else if (token.startsWith("`")) {
      out.push({ type: "code", value: inner });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < input.length) {
    out.push({ type: "text", value: input.slice(lastIndex) });
  }
  return out;
}

/**
 * Pure, XSS-safe Markdown tokenizer. Never produces HTML strings or executes
 * script content; callers render plain React text nodes from the returned AST.
 */
export function parseSafeMarkdown(text: string): MarkdownSegment[] {
  if (!text) return [];
  const segments: MarkdownSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  FENCED_BLOCK_RE.lastIndex = 0;

  while ((match = FENCED_BLOCK_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push(...parseInlineSegments(text.slice(lastIndex, match.index)));
    }
    const lang = match[1]?.trim() || undefined;
    const code = match[2].replace(/\n$/, "");
    segments.push({ type: "codeblock", value: code, lang });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push(...parseInlineSegments(text.slice(lastIndex)));
  }
  return segments;
}
