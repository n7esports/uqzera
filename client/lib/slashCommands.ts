export type ParsedSlashCommand =
  | { kind: "ttl"; seconds: number }
  | { kind: "poll"; question: string; options: string[] }
  | { kind: "verify" }
  | { kind: "export" }
  | { kind: "error"; message: string };

export interface PollPayload {
  kind: "uqz-poll-v1";
  id: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
}

const POLL_PREFIX = "__UQZ_POLL_V1__:";

export function parseSlashCommand(input: string): ParsedSlashCommand | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return null;

  const [rawCmd, ...restParts] = trimmed.split(/\s+/);
  const cmd = rawCmd.toLowerCase();
  const arg = restParts.join(" ").trim();

  if (cmd === "/ttl") {
    const lower = arg.toLowerCase();
    if (!lower || lower === "off" || lower === "0") {
      return { kind: "ttl", seconds: 0 };
    }
    if (lower === "5m") return { kind: "ttl", seconds: 300 };
    if (lower === "1h") return { kind: "ttl", seconds: 3600 };
    if (lower === "24h" || lower === "1d") return { kind: "ttl", seconds: 86400 };
    if (lower === "7d") return { kind: "ttl", seconds: 7 * 86400 };
    if (lower === "30d") return { kind: "ttl", seconds: 30 * 86400 };
    return {
      kind: "error",
      message: "Usage: /ttl off | 5m | 1h | 24h | 7d | 30d",
    };
  }

  if (cmd === "/poll") {
    const parts = arg
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 3) {
      return {
        kind: "error",
        message: "Usage: /poll Question | Option A | Option B",
      };
    }
    return {
      kind: "poll",
      question: parts[0],
      options: parts.slice(1, 7),
    };
  }

  if (cmd === "/verify") return { kind: "verify" };
  if (cmd === "/export") return { kind: "export" };

  return null;
}

export function encodePollMessage(question: string, options: string[]): string {
  const payload: PollPayload = {
    kind: "uqz-poll-v1",
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `poll-${Date.now()}`,
    question,
    options,
    votes: {},
  };
  return `${POLL_PREFIX}${JSON.stringify(payload)}`;
}

export function parsePollMessage(content: string): PollPayload | null {
  if (!content.startsWith(POLL_PREFIX)) return null;
  try {
    const parsed = JSON.parse(content.slice(POLL_PREFIX.length)) as Partial<PollPayload>;
    if (
      parsed.kind !== "uqz-poll-v1" ||
      typeof parsed.id !== "string" ||
      typeof parsed.question !== "string" ||
      !Array.isArray(parsed.options) ||
      parsed.options.length < 2
    ) {
      return null;
    }
    return {
      kind: "uqz-poll-v1",
      id: parsed.id,
      question: parsed.question,
      options: parsed.options.map(String),
      votes:
        parsed.votes && typeof parsed.votes === "object"
          ? (parsed.votes as Record<string, number>)
          : {},
    };
  } catch {
    return null;
  }
}

export function applyPollVote(
  poll: PollPayload,
  voterId: string,
  optionIndex: number,
): PollPayload {
  if (optionIndex < 0 || optionIndex >= poll.options.length) return poll;
  return {
    ...poll,
    votes: {
      ...poll.votes,
      [voterId]: optionIndex,
    },
  };
}
