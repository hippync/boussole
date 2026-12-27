// What the browser receives never holds a text that is still locked, nor a field nobody expects. Pure: watch.ts feeds
// it. Not seen: a value that is encrypted, cut in pieces or in base64.

/** Name → a text the student must not see yet. The test unlocks them itself: it never asks the server what is. */
export type Locked = ReadonlyMap<string, string>;

/** A response, as the browser is about to get it. */
export interface Answer {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Buffer;
}

const QUESTION = ["id", "text", "options"];
const CORRECTION = ["id", "result", "choice", "correct", "why"];
const under = (parent: string, names: string[]) => [parent, ...names.map((n) => `${parent}.${n}`)];
const OK = ["ok"];
const TURN = [
  ...[
    "reply",
    "hint_level",
    "refusal",
    "misconception",
    "answer_check",
    "checks_left",
    "exercise_id",
    "grounded",
  ],
  ...under("visual", [
    "template",
    "title",
    ...under("rows[]", ["field", "answer", "expected", "ok"]),
    "rows",
  ]),
];

/**
 * Every route the site calls, and every field its reply may hold. The right option of a quiz is only a number, so no
 * search can find it: an unexpected field is what gives it away.
 */
const ROUTES: [method: string, path: RegExp, fields: string[]][] = [
  ["POST", /^\/auth\/(invitations\/accept|password-reset|login|logout)$/, OK],
  ["GET", /^\/me$/, ["user_id", "course_id", "role"]],
  [
    "GET",
    /^\/course$/,
    [
      "title",
      "notions",
      ...under("notions[]", ["id", "title", "prerequisites", "prerequisites[]", "exercise_count"]),
    ],
  ],
  [
    "GET",
    /^\/notions\/[^/]+$/,
    [
      ...["id", "title", "source", "exercises", "exercises[]", "passages", "visuals"],
      ...under("passages[]", ["id", "type", "source", "text"]),
      ...under("visuals[]", ["template", "notion", "title", "min_hint_level", "chunk_ids", "chunk_ids[]"]),
      ...under("visuals[]", ["steps", "steps[]", "steps[].caption", "steps[].stack"]),
      ...under("visuals[].steps[].stack[]", ["tag", "text", "tone"]),
      ...under("visuals[]", ["limit", "unit", "segments"]),
      ...under("visuals[].segments[]", ["id", "label", "value", "removable"]),
    ],
  ],
  [
    "GET",
    /^\/exercises\/[^/]+$/,
    [
      ...["id", "statement", "hint_level", "checks_left", "max_checks", "hints"],
      ...under("notion", ["id", "title"]),
      ...under("hints[]", ["level", "body"]),
    ],
  ],
  ["POST", /^\/exercises\/[^/]+\/(attempts|hints|messages)$/, TURN],
  ["GET", /^\/quizzes$/, ["quizzes", ...under("quizzes[]", ["notion_id", "status"])]],
  [
    "GET",
    /^\/quizzes\/[^/]+$/,
    ["notion_id", "questions", ...under("questions[]", QUESTION), "questions[].options[]"],
  ],
  [
    "POST",
    /^\/quizzes\/[^/]+\/submissions$/,
    ["notion_id", "score", "total", "mastered", "questions", ...under("questions[]", CORRECTION)],
  ],
];

/** The headers the site and the API are known to send. */
const HEADERS = [
  ...["cache-control", "connection", "content-length", "content-type", "date", "etag", "keep-alive"],
  ...["last-modified", "set-cookie", "transfer-encoding", "vary"],
  // On the files of the built site only, by `vite preview`.
  ...["access-control-allow-origin", "content-encoding"],
];
const COOKIE = "boussole_session";

/** Everything wrong with a response: a locked text anywhere in it, an unknown header or cookie, or an unknown field. */
export function problemsOf(answer: Answer, locked: Locked): string[] {
  const { pathname } = new URL(answer.url);
  const name = `${answer.method} ${pathname}`;
  const problems = [
    ...leaksIn(`${name} (address)`, answer.url, locked),
    ...leaksIn(`${name} (headers)`, JSON.stringify(answer.headers), locked),
    ...leaksIn(`${name} (body)`, answer.body.toString("utf8"), locked),
    ...Object.keys(answer.headers)
      .filter((header) => !HEADERS.includes(header.toLowerCase()))
      .map((header) => `${name} has an unknown header: ${header}`),
    // Playwright gives several cookies one per line.
    ...(answer.headers["set-cookie"]?.split("\n") ?? [])
      .map((cookie) => cookie.split("=")[0] ?? "")
      .filter((cookie) => cookie !== COOKIE)
      .map((cookie) => `${name} sets an unknown cookie: ${cookie}`),
  ];
  return pathname.startsWith("/api/")
    ? [...problems, ...unknownFields(answer.method, pathname.slice("/api".length), answer.body)]
    : problems;
}

function unknownFields(method: string, path: string, body: Buffer): string[] {
  const route = ROUTES.find(([m, pattern]) => m === method && pattern.test(path));
  if (!route) return [`${method} ${path} is not a route the test knows`];
  let data: unknown;
  try {
    data = JSON.parse(body.toString("utf8"));
  } catch {
    return [`${method} ${path} did not answer in JSON`];
  }
  const found = [...fieldsOf(data)];
  // A refusal says its error and nothing else.
  const known = found.includes("error") ? ["error"] : route[2];
  return found
    .filter((field) => !known.includes(field))
    .map((field) => `${method} ${path} has an unknown field: ${field}`);
}

/** `questions`, `questions[]`, `questions[].id`... each once. */
function fieldsOf(data: unknown, at = "", found = new Set<string>()): Set<string> {
  if (Array.isArray(data)) {
    for (const item of data as unknown[]) {
      if (at) found.add(`${at}[]`);
      fieldsOf(item, `${at}[]`, found);
    }
  } else if (typeof data === "object" && data !== null) {
    for (const [key, value] of Object.entries(data)) {
      const field = at ? `${at}.${key}` : key;
      found.add(field);
      fieldsOf(value, field, found);
    }
  }
  return found;
}

/** The locked texts found in `text`, as it is or decoded. The message names a locked text, and never quotes it. */
export function leaksIn(place: string, text: string, locked: Locked): string[] {
  const forms = [plain(text), plain(decoded(text))];
  return [...locked]
    .filter(([, secret]) => forms.some((form) => form.includes(plain(secret))))
    .map(([name]) => `${place} shows ${name}`);
}

/** Without case, accents or repeated spaces. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
}

/** The escapes of an address, of JSON or JavaScript, and of HTML. */
function decoded(text: string): string {
  return text
    .replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    })
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[nrt]/g, " ")
    .replace(/&#x([0-9a-f]{1,5});/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d{1,6});/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}
