// The question box of the exercise page (#88): every outcome of POST /exercises/:id/messages. All content is invented.
import type { ExerciseView, TutorReply } from "@boussole/api-types";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { fakeApi, json, late, ME, me, NEVER, NO_SESSION } from "./helpers.ts";

const VIEW: ExerciseView = {
  id: "X1",
  notion: { id: "notion.inventee", title: "Notion inventée" },
  statement: "Quelle couleur porte le fanion ?",
  hint_level: 0,
  checks_left: 5,
  max_checks: 5,
  hints: [],
};
const HINT_1 = { level: 1, body: "Regarde le mât de près." };
const AT_1: ExerciseView = { ...VIEW, hint_level: 1, checks_left: 4, hints: [HINT_1] };
const QUESTION = "C'est quoi, un fanion ?";
const ANSWER = "Un petit drapeau. Où en vois-tu un ?";
const REPLY: TutorReply = {
  reply: ANSWER,
  hint_level: 0,
  refusal: false,
  checks_left: 5,
  exercise_id: "X1",
  grounded: true,
};
const WRONG: TutorReply = {
  ...REPLY,
  reply: "Tu décris le drapeau du voisin.",
  answer_check: "wrong",
  misconception: null,
  visual: {
    template: "answer_vs_expected",
    title: "TA RÉPONSE VS L'ATTENDU",
    rows: [{ field: "fanion", answer: "rouge", expected: "texte", ok: false }],
  },
};
const NOTION = json(200, { id: "notion.inventee", title: "Notion inventée", exercises: ["X0", "X1", "X2"] });
const GET = "GET /api/exercises/X1";
const ASK = "POST /api/exercises/X1/messages";
const ATTEMPT = "POST /api/exercises/X1/attempts";
const HINT = "POST /api/exercises/X1/hints";
const TEXT = "Le fanion est rouge.";

beforeEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/exercices/X1");
});
const card = () => within(screen.getByRole("region", { name: "Poser une question" }));
const box = () => screen.getByLabelText("Ta question") as HTMLTextAreaElement;
const attemptBox = () => screen.getByLabelText("Ta tentative") as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole("button", { name });
const ask = () => button("Envoyer ma question");
const submit = () => button("Soumettre ma tentative");
const askHint = () => button("Demander un indice");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const ready = () =>
  waitFor(() => expect(ask().getAttribute("aria-disabled")).toBe("false"), { timeout: 2000 });
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const posts = (sent: { method: string; path: string }[]) =>
  sent.filter((s) => s.method === "POST").map((s) => s.path.split("/").at(-1));
const ladder = () => screen.getByRole("complementary", { name: "Indices" }).textContent;

async function openPage(answers: Parameters<typeof fakeApi>[0]) {
  const sent = fakeApi({
    "GET /api/me": [ME],
    "GET /api/notions/notion.inventee": [NOTION],
    [GET]: [json(200, VIEW)],
    ...answers,
  });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Exercice X1" });
  return sent;
}
/** Opens the page, then the question card. */
async function open(answers: Parameters<typeof fakeApi>[0]) {
  const sent = await openPage(answers);
  fireEvent.click(button("Poser une question"));
  return sent;
}
/** Opens the page and asks QUESTION. */
async function asked(reply: Parameters<typeof fakeApi>[0][string][number], view = VIEW) {
  const sent = await open({ [GET]: [json(200, view)], [ASK]: [reply] });
  type(box(), QUESTION);
  fireEvent.click(ask());
  return sent;
}

it("opens with a button, so only the attempt box shows at first, and goes to its box", async () => {
  await openPage({});
  expect(screen.getAllByRole("textbox")).toEqual([attemptBox()]);
  fireEvent.click(button("Poser une question"));
  expect(document.activeElement).toBe(box());
  expect(screen.queryByRole("button", { name: "Poser une question" })).toBeNull();
});

it("no check left: a question can still be asked, and nothing points to the attempt box", async () => {
  await open({ [GET]: [json(200, { ...VIEW, checks_left: 0 })], [ASK]: [json(200, REPLY)] });
  expect(card().queryByText(/Ta tentative/)).toBeNull();
  type(box(), QUESTION);
  fireEvent.click(ask());
  await card().findByText(ANSWER);
});

it("a right answer: the card stays, with the last reply and the question being written", async () => {
  await open({
    [ASK]: [json(200, REPLY)],
    [ATTEMPT]: [json(200, { ...REPLY, reply: "C'est juste.", answer_check: "correct" })],
  });
  type(box(), QUESTION);
  fireEvent.click(ask());
  await screen.findByText(ANSWER);
  await ready();
  type(box(), "Et le mât ?");
  fireEvent.click(submit());
  await screen.findByRole("heading", { name: "Réponse juste" });
  card().getByText(ANSWER);
  expect(box().value).toBe("Et le mât ?");
  expect(card().queryByText(/Ta tentative/)).toBeNull();
});

it("shows the reply under the question, and empties the box", async () => {
  const sent = await asked(json(200, REPLY));
  const title = await screen.findByRole("heading", { name: "Réponse à ta question" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  card().getByText(ANSWER);
  card().getByText(QUESTION);
  expect(box().value).toBe("");
  expect(sent.find((s) => s.method === "POST")).toMatchObject({
    path: "/api/exercises/X1/messages",
    body: JSON.stringify({ text: QUESTION }),
    user: "u1",
  });
});

it("says that a question uses no check and unlocks no hint", async () => {
  await open({});
  const help = document.getElementById(box().getAttribute("aria-describedby") ?? "")?.textContent;
  expect(help).toContain("aucune vérification");
  expect(help).toContain("aucun indice");
  expect(help).toContain("Ta tentative");
});

it("leaves the ladder, the checks and the attempt alone, whatever the reply's numbers", async () => {
  const sent = await open({ [ASK]: [json(200, { ...REPLY, hint_level: 2, checks_left: 1 })] });
  type(attemptBox(), TEXT);
  type(box(), QUESTION);
  const before = ladder();
  const reads = sent.filter((s) => s.path === "/api/exercises/X1").length;
  fireEvent.click(ask());
  await screen.findByText(ANSWER);
  await ready();
  expect(ladder()).toBe(before);
  expect(attemptBox().value).toBe(TEXT);
  screen.getByText("Écris ta réponse dans tes mots. Une réponse incomplète compte aussi.");
  expect(sent.filter((s) => s.path === "/api/exercises/X1")).toHaveLength(reads);
});

it("a refusal: says so in its title, with the server's text", async () => {
  await asked(json(200, { ...REPLY, reply: "Je ne peux pas faire ce travail.", refusal: true }));
  await screen.findByRole("heading", { name: "Pas de réponse cette fois" });
  card().getByText("Je ne peux pas faire ce travail.");
  card().getByText(QUESTION);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("a reply that is only the hint already unlocked: leads to it instead of showing it twice", async () => {
  await asked(json(200, { ...REPLY, reply: HINT_1.body, hint_level: 1, grounded: false }), AT_1);
  await screen.findByRole("heading", { name: "Réponse à ta question" });
  card().getByText(/Repars de l'indice/);
  expect(screen.getAllByText(HINT_1.body)).toHaveLength(1);
  fireEvent.click(button("Relire l'indice 1"));
  await waitFor(() => expect(document.activeElement?.textContent).toContain(HINT_1.body));
});

it("the hourly limit: the server's text without the hint it ends with", async () => {
  const reply = `Beaucoup de messages.\n\n${HINT_1.body}`;
  await asked(json(200, { ...REPLY, reply, hint_level: 1, refusal: true }), AT_1);
  await screen.findByRole("heading", { name: "Pas de réponse cette fois" });
  card().getByText("Beaucoup de messages.");
  expect(screen.getAllByText(HINT_1.body)).toHaveLength(1);
  button("Relire l'indice 1");
});

it("a question about another exercise: says which, and shows that exercise's hint whole", async () => {
  // The same words as this exercise's hint: they still belong to the other one.
  await asked(json(200, { ...REPLY, reply: HINT_1.body, hint_level: 1, exercise_id: "X2" }), AT_1);
  await screen.findByText("Cette réponse porte sur l'exercice X2.");
  card().getByText(HINT_1.body);
  expect(screen.queryByRole("button", { name: "Relire l'indice 1" })).toBeNull();
});

it.each([
  ["about this exercise", "X1"],
  ["about none", null],
])("a reply %s names no other", async (_, exercise_id) => {
  await asked(json(200, { ...REPLY, exercise_id }));
  await screen.findByText(ANSWER);
  expect(screen.queryByText(/Cette réponse porte sur/)).toBeNull();
});

it("a blank question is not sent: says so and goes to the box", async () => {
  const sent = await open({});
  type(box(), "  \n ");
  fireEvent.click(ask());
  expect(card().getByRole("alert").textContent).toBe("Écris d'abord ta question.");
  expect(document.activeElement).toBe(box());
  await settle();
  expect(posts(sent)).toEqual([]);
});

it.each([
  ["turn already running", json(409, { error: "turn_in_progress" }), /encore en cours/],
  ["text too long", json(413, { error: "text_too_long" }), /4000 caractères/],
  ["exercise gone", json(404, { error: "unknown_exercise" }), /n'est plus disponible/],
  ["account changed and back", json(409, { error: "account_changed" }), /Réessaie dans un moment/],
  ["network failure", "down" as const, /Ta question est toujours là/],
])("%s: an error in the card, the question kept, and a new try removes it", async (_, answer, message) => {
  const sent = await open({ [ASK]: [answer, NEVER] });
  type(box(), QUESTION);
  fireEvent.click(ask());
  expect((await screen.findByRole("alert")).textContent).toMatch(message);
  card().getByRole("alert");
  expect(box().value).toBe(QUESTION);
  await ready();
  fireEvent.click(ask());
  expect(screen.queryByRole("alert")).toBeNull();
  await waitFor(() => expect(posts(sent)).toHaveLength(2));
});

it("an attempt's error stays out of the card", async () => {
  await open({ [ATTEMPT]: [json(413, { error: "text_too_long" })] });
  fireEvent.click(submit());
  await screen.findByRole("alert");
  expect(card().queryByRole("alert")).toBeNull();
});

it("session expired: the sign-in dialog, the question kept under it", async () => {
  await asked(NO_SESSION);
  await screen.findByRole("dialog", { name: "Ta session a expiré" });
  expect(box().value).toBe(QUESTION);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("a failed question leaves the last reply with its own question", async () => {
  await open({ [ASK]: [json(200, REPLY), "down"] });
  type(box(), QUESTION);
  fireEvent.click(ask());
  await screen.findByText(ANSWER);
  await ready();
  type(box(), "Et le mât ?");
  fireEvent.click(ask());
  await screen.findByRole("alert");
  card().getByText(QUESTION);
  card().getByText(ANSWER);
  expect(box().value).toBe("Et le mât ?");
});

it("the next reply replaces the last one, and takes the focus even when it is the same", async () => {
  await open({ [ASK]: [json(200, REPLY)] });
  type(box(), QUESTION);
  fireEvent.click(ask());
  const first = await screen.findByRole("heading", { name: "Réponse à ta question" });
  await ready();
  type(box(), "Et le mât ?");
  ask().focus();
  fireEvent.click(ask());
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Réponse à ta question"));
  expect(document.activeElement).not.toBe(first);
  card().getByText("Et le mât ?");
  expect(screen.queryByText(QUESTION)).toBeNull();
});

it("a question keeps the feedback and its comparison; an attempt keeps the question's reply", async () => {
  await open({ [ASK]: [json(200, REPLY)], [ATTEMPT]: [json(200, WRONG)] });
  type(box(), QUESTION);
  fireEvent.click(ask());
  await screen.findByText(ANSWER);
  await ready();
  fireEvent.click(submit());
  const feedback = await screen.findByRole("region", { name: "À revoir" });
  card().getByText(ANSWER);
  await ready();
  type(box(), "Et le mât ?");
  fireEvent.click(ask());
  await card().findByText("Et le mât ?");
  expect(screen.getByRole("region", { name: "À revoir" })).toBe(feedback);
  within(feedback).getByText("Forme attendue");
  within(feedback).getByText("Tu décris le drapeau du voisin.");
  screen.getByRole("region", { name: "Réponse à ta question" });
});

const reopen = async (user: string) => {
  cleanup();
  await open({ "GET /api/me": [me(user)] });
};

it("a reload or another account shows neither the question nor its reply", async () => {
  await asked(json(200, REPLY));
  await screen.findByText(ANSWER);
  type(box(), "Une autre question");
  for (const user of ["u1", "u2"]) {
    await reopen(user);
    expect(document.body.textContent).not.toContain(ANSWER);
    expect(document.body.textContent).not.toContain(QUESTION);
    expect(box().value).toBe("");
  }
  expect(sessionStorage).toHaveLength(0);
});

it.each([
  ["a question", ASK, ask],
  ["an attempt", ATTEMPT, submit],
  ["a hint request", HINT, askHint],
])("while %s waits, and just after, none of the three can be sent", async (_, route, first) => {
  const { answer, arrive } = late();
  const sent = await open({ [route]: [answer] });
  type(box(), QUESTION);
  fireEvent.click(first());
  const pressAll = async () => {
    for (const each of [ask, submit, askHint]) {
      expect(each().getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(each());
    }
    await settle();
    expect(posts(sent)).toHaveLength(1);
  };
  await pressAll();
  expect(screen.getAllByText(/^Boussole (lit|cherche)/)).toHaveLength(1);
  expect([box().readOnly, attemptBox().readOnly]).toEqual([true, true]);
  arrive(json(413, { error: "text_too_long" }));
  await screen.findByRole("alert");
  expect([box().readOnly, attemptBox().readOnly]).toEqual([false, false]);
  await pressAll();
  await ready();
  fireEvent.click(ask());
  await waitFor(() => expect(posts(sent)).toHaveLength(2));
});

it("says that it waits, in the card only", async () => {
  const { answer, arrive } = late();
  await asked(answer);
  expect(card().getByRole("status").textContent).toContain("Boussole lit ta question");
  expect(screen.getAllByText(/Boussole lit/)).toHaveLength(1);
  arrive(json(200, REPLY));
  await screen.findByText(ANSWER);
  expect(card().getByRole("status").textContent).toBe("");
});

it("gives up on a question that never gets an answer", async () => {
  await open({ [ASK]: [NEVER] });
  type(box(), QUESTION);
  vi.useFakeTimers();
  try {
    fireEvent.click(ask());
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.getByRole("alert").textContent).toContain("tu peux la renvoyer");
  } finally {
    vi.useRealTimers();
  }
});

it("a key held down neither sends again nor fills the box with blank lines", async () => {
  await open({});
  for (const target of [ask(), box()]) {
    // False: the browser is told to do nothing.
    expect(fireEvent.keyDown(target, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(target, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(target, { key: "Tab" })).toBe(true);
  }
});

it("shows HTML in a question and in its reply as text", async () => {
  const html = "<img src=x onerror=alert(1)>";
  await open({ [ASK]: [json(200, { ...REPLY, reply: `Voici ${html}` })] });
  type(box(), html);
  fireEvent.click(ask());
  await screen.findByText(`Voici ${html}`);
  card().getByText(html);
  expect(document.querySelector("img")).toBeNull();
});
