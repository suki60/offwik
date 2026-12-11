// The RAG prompt, shared by rag-eval.ts (Node) and the web app (browser).

export type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

// One retrieved chunk. `content` starts with "Title\n\n" (see chunker.ts).
export type Passage = { title: string; url: string; content: string };

// The model cites passages by number, not by URL: a small model can garble a
// long URL, "[2]" is hard to get wrong. citedPassages turns it back into a
// title + URL.
const SYSTEM_PROMPT = `You answer questions using only the numbered passages the user gives you.
Rules:
- Answer in one short sentence.
- End your answer with the number of the passage you used in square brackets.
- If the passages do not contain the answer, reply exactly: I don't know.`;

// Few-shot example, sent as an earlier user/assistant turn about made-up
// content: the model sees the format in use instead of a sentence to copy
// (scores in PLAN.md, stage 7). Passage 1 is a distractor, so it also shows
// picking the passage that holds the answer.
const EXAMPLE_QUESTION = "When was the village of Quillby founded?";

const EXAMPLE_PASSAGES: Passage[] = [
  {
    title: "Brindle Creek",
    url: "",
    content:
      "Brindle Creek\n\nBrindle Creek is a small river in Ontario, Canada. It is 14 km long.",
  },
  {
    title: "Quillby",
    url: "",
    content:
      "Quillby\n\nQuillby is a fishing village in Denmark. It was founded in 1732.",
  },
];

const EXAMPLE_ANSWER = "Quillby was founded in 1732 [2].";

// Passages first, question last (the last thing the model reads). Each
// chunk's "Title\n\n" prefix is dropped: the title is on the [n] line.
function userMessage(question: string, passages: Passage[]): Message {
  const context = passages
    .map(
      (passage, i) =>
        `[${i + 1}] ${passage.title}\n${passage.content.slice(passage.title.length).trim()}`,
    )
    .join("\n\n");

  return {
    role: "user",
    content: `Passages:\n\n${context}\n\nQuestion: ${question}`,
  };
}

// history: earlier chat turns as plain text, without their passages (they
// would cost ~1,500 prompt tokens each). rag-eval sends none.
export function buildMessages(
  question: string,
  passages: Passage[],
  history: Message[] = [],
): Message[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    userMessage(EXAMPLE_QUESTION, EXAMPLE_PASSAGES),
    { role: "assistant", content: EXAMPLE_ANSWER },
    ...history,
    userMessage(question, passages),
  ];
}

// For messages the router sends without a search: small talk, or work on an
// earlier answer ("say it more simply"). No passages, so no citations.
const CHAT_SYSTEM_PROMPT = `You are a friendly assistant in a chat about Wikipedia articles.
Reply briefly. If the user asks for a fact you are not sure about, say so.`;

export function buildChatMessages(
  message: string,
  history: Message[],
): Message[] {
  return [
    { role: "system", content: CHAT_SYSTEM_PROMPT },
    ...history,
    { role: "user", content: message },
  ];
}

// The passages a reply cites: every [n] that points at a real passage, in
// order of first mention. Numbers outside 1..passages.length are ignored.
export function citedPassages(reply: string, passages: Passage[]) {
  const numbers = [...reply.matchAll(/\[(\d+)\]/g)].map((match) =>
    Number(match[1]),
  );

  return [...new Set(numbers)]
    .map((n) => passages[n - 1])
    .filter((passage) => passage !== undefined);
}

// The router: one short call before each chat message decides whether to
// search, and rewrites a follow-up ("when was he born?") into a question the
// embedder can use on its own. Reply format: "SEARCH: <question>" or "NONE".
const ROUTE_PROMPT = `You decide if a chat message needs a Wikipedia search.
Reply with one line only, in one of these two forms:
SEARCH: <the message as a question that makes sense without the conversation>
NONE
Use SEARCH for any question about facts: people, places, things, events, dates, numbers.
Use NONE for greetings, thanks, and requests to change or explain the previous answer.`;

// The conversation goes in as text inside one user message, so the model
// labels it instead of carrying on with the chat.
function routeMessage(message: string, history: Message[]): Message {
  const conversation = history
    .map(
      ({ role, content }) =>
        `${role === "user" ? "User" : "Assistant"}: ${content}`,
    )
    .join("\n");

  return {
    role: "user",
    content: `Conversation:\n${conversation || "(none)"}\n\nMessage: ${message}`,
  };
}

// Few-shot turns about made-up content, like EXAMPLE_PASSAGES above.
const ROUTE_HISTORY: Message[] = [
  { role: "user", content: "Who founded Quillby?" },
  { role: "assistant", content: "Quillby was founded by Ole Jensen [2]." },
];

const ROUTE_EXAMPLES: [string, Message[], string][] = [
  ["When was he born?", ROUTE_HISTORY, "SEARCH: When was Ole Jensen born?"],
  ["Thanks!", [], "NONE"],
  ["Say that more simply.", ROUTE_HISTORY, "NONE"],
  [
    "How long is Brindle Creek?",
    ROUTE_HISTORY,
    "SEARCH: How long is Brindle Creek?",
  ],
];

export function buildRouteMessages(
  message: string,
  history: Message[],
): Message[] {
  return [
    { role: "system", content: ROUTE_PROMPT },
    ...ROUTE_EXAMPLES.flatMap(([example, exampleHistory, reply]): Message[] => [
      routeMessage(example, exampleHistory),
      { role: "assistant", content: reply },
    ]),
    routeMessage(message, history),
  ];
}

// The search question, or null for no search. Only a clear "NONE" skips the
// search: a garbled reply searches with the message as it is, since answering
// a fact from the 1B model's memory is the worse mistake.
export function parseRoute(reply: string, message: string) {
  if (/^\s*NONE\b/i.test(reply)) return null;
  return reply.match(/SEARCH:\s*(.+)/i)?.[1].trim() || message;
}
