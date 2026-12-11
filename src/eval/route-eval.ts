import { CHAT_MODEL, chat } from "../ollama.ts";
import { buildRouteMessages, type Message, parseRoute } from "../rag.ts";
import { questions } from "./questions.ts";

// Does the router search when it should, and rewrite follow-ups well?
// - The 48 gold questions, no history: all must route to SEARCH.
// - Chat cases: small talk and work on the last answer must be NONE;
//   follow-ups must be SEARCH, and the rewrite must name what "it" is.
// Usage: npm run route-eval   (CHAT_MODEL=<ollama model> to compare another)

// A real earlier turn: a gold question and the reply the app would show.
function turn(question: string, reply: string): Message[] {
  return [
    { role: "user", content: question },
    { role: "assistant", content: reply },
  ];
}

const loachapoka = turn(
  "What does the name of the town Loachapoka in Alabama mean?",
  "Loachapoka means turtle [1].",
);
const langeoog = turn(
  "How long is the island railway on Langeoog?",
  "The island railway on Langeoog is 2.4 km long [3].",
);
const harashim = turn(
  "Which settlement is the wettest in Israel?",
  "Harashim is the wettest settlement in Israel [1].",
);

// expected: null = NONE, a word = SEARCH with that word in the rewrite.
const cases: {
  message: string;
  history: Message[];
  expected: string | null;
}[] = [
  { message: "hi", history: [], expected: null },
  { message: "Good morning!", history: [], expected: null },
  { message: "What can you do?", history: [], expected: null },
  { message: "What is 17 times 3?", history: [], expected: null },
  { message: "Write a haiku about rain.", history: [], expected: null },
  { message: "Thanks, that helps.", history: loachapoka, expected: null },
  { message: "Say that more simply.", history: langeoog, expected: null },
  {
    message: "Translate that into Spanish.",
    history: harashim,
    expected: null,
  },
  { message: "What did you just say?", history: loachapoka, expected: null },
  {
    message: "How many people live there?",
    history: loachapoka,
    expected: "Loachapoka",
  },
  {
    message: "Which country is that island in?",
    history: langeoog,
    expected: "Langeoog",
  },
  { message: "When was it founded?", history: harashim, expected: "Harashim" },
  {
    message: "How much rain does it get?",
    history: harashim,
    expected: "Harashim",
  },
  {
    message: "What is the capital of Mongolia?",
    history: loachapoka,
    expected: "Mongolia",
  },
];

let searched = 0;

for (const { question } of questions) {
  const query = parseRoute(
    await chat(buildRouteMessages(question, [])),
    question,
  );
  if (query) searched++;
  else console.log(`✗ NONE for a gold question: ${question}`);
}

let right = 0;

for (const { message, history, expected } of cases) {
  const reply = await chat(buildRouteMessages(message, history));
  const query = parseRoute(reply, message);

  const isRight =
    expected === null
      ? query === null
      : query?.toLowerCase().includes(expected.toLowerCase()) === true;

  if (isRight) right++;

  console.log(
    `${isRight ? "✓" : "✗"} ${message}\n   expected: ${expected === null ? "NONE" : `SEARCH with "${expected}"`}\n   model:    ${reply.replace(/\s+/g, " ").trim()}\n`,
  );
}

console.log(`Router with ${CHAT_MODEL}:`);
console.log(`  gold questions searched: ${searched}/${questions.length}`);
console.log(`  chat cases right:        ${right}/${cases.length}`);
