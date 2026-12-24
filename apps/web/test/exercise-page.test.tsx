// The exercise page (#83): every outcome of the tutoring routes. All content is invented.
import type { ExerciseView, TutorReply } from "@boussole/api-types";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { navigate } from "../src/router.tsx";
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
const HINT_2 = { level: 2, body: "Compare les deux fanions." };
const AT_1: ExerciseView = { ...VIEW, hint_level: 1, checks_left: 4, hints: [HINT_1] };
const REPLY: TutorReply = { reply: "", hint_level: 0, refusal: false, checks_left: 5, exercise_id: "X1" };
const WRONG: TutorReply = {
  ...REPLY,
  reply: `Tu décris le drapeau du voisin.\n\n${HINT_1.body}`,
  hint_level: 1,
  answer_check: "wrong",
  misconception: "idee_fausse_inventee",
  checks_left: 4,
};
const NOTION = json(200, { id: "notion.inventee", title: "Notion inventée", exercises: ["X0", "X1", "X2"] });
const GET = "GET /api/exercises/X1";
const ATTEMPT = "POST /api/exercises/X1/attempts";
const HINT = "POST /api/exercises/X1/hints";
const TEXT = "Le fanion est rouge.";

beforeEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/exercices/X1");
});
const box = () => screen.getByLabelText("Ta tentative") as HTMLTextAreaElement;
const submit = () => screen.getByRole("button", { name: "Soumettre ma tentative" });
/** The buttons rest for a second after each reply. */
const ready = () =>
  waitFor(() => expect(submit().getAttribute("aria-disabled")).toBe("false"), { timeout: 2000 });
const posts = (sent: { method: string }[]) => sent.filter((s) => s.method === "POST").length;
const places = () =>
  within(screen.getByRole("list", { name: "Indices" }))
    .getAllByRole("listitem")
    .map((place) => place.textContent);
/** The look of each place. */
const looks = () =>
  within(screen.getByRole("list", { name: "Indices" }))
    .getAllByRole("listitem")
    .map((place) => place.className);
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const LOCKED = (n: number) => `Indice ${n}verrouillé`;

async function open(answers: Parameters<typeof fakeApi>[0]) {
  const sent = fakeApi({ "GET /api/me": [ME], "GET /api/notions/notion.inventee": [NOTION], ...answers });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Exercice X1" });
  return sent;
}
/** Opens the page, writes TEXT and sends it. `views`: what each reading of the exercise answers. */
async function attempt(reply: Parameters<typeof fakeApi>[0][string][number], views = [VIEW]) {
  const sent = await open({ [GET]: views.map((v) => json(200, v)), [ATTEMPT]: [reply] });
  fireEvent.change(box(), { target: { value: TEXT } });
  fireEvent.click(submit());
  return sent;
}

it("shows the statement, three locked places and the checks left, and nothing more about a locked hint", async () => {
  await open({ [GET]: [json(200, VIEW)] });
  screen.getByText(VIEW.statement);
  screen.getByText("Mode Exercices");
  expect(places()).toEqual([LOCKED(1), LOCKED(2), LOCKED(3)]);
  screen.getByText("Vérifications restantes : 5 sur 5");
  expect(document.title).toBe("Exercice X1 · Boussole");
});

it("shows the ladder as the server gives it after a reload", async () => {
  await open({ [GET]: [json(200, { ...AT_1, hint_level: 2, checks_left: 1, hints: [HINT_1, HINT_2] })] });
  expect(places()).toEqual([
    `Indice 1déjà utilisé${HINT_1.body}`,
    `Indice 2débloqué${HINT_2.body}`,
    LOCKED(3),
  ]);
  screen.getByText("Vérifications restantes : 1 sur 5");
  expect(screen.queryByRole("button", { name: "Demander un indice" })).toBeNull();
});

it("wrong: the feedback, the new hint in the ladder only, the text still in the box", async () => {
  const sent = await attempt(json(200, WRONG), [VIEW, AT_1]);
  const title = await screen.findByRole("heading", { name: "À revoir" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  screen.getByText("Tu décris le drapeau du voisin.");
  expect(screen.getAllByText(HINT_1.body)).toHaveLength(1);
  expect(places()).toEqual([`Indice 1débloqué${HINT_1.body}`, LOCKED(2), LOCKED(3)]);
  screen.getByText("Vérifications restantes : 4 sur 5");
  expect(box().value).toBe(TEXT);
  expect(document.body.textContent).not.toContain("idee_fausse_inventee");
  expect(sent.find((s) => s.method === "POST")?.body).toBe(JSON.stringify({ text: TEXT }));
  fireEvent.click(screen.getByRole("button", { name: "Indice 1 débloqué : le lire" }));
  await waitFor(() => expect(document.activeElement?.textContent).toContain(HINT_1.body));
});

it("wrong again with no new hint: sends the student back to the hint they have", async () => {
  await attempt(json(200, WRONG), [AT_1, { ...AT_1, checks_left: 3 }]);
  await screen.findByRole("button", { name: "Relire l'indice 1" });
  screen.getByText("Vérifications restantes : 3 sur 5");
});

it("keeps the hint in the reply when the ladder cannot be read again", async () => {
  await open({ [GET]: [json(200, VIEW), "down"], [ATTEMPT]: [json(200, WRONG)] });
  fireEvent.click(submit());
  await screen.findByRole("heading", { name: "À revoir" });
  expect(document.body.textContent).toContain(HINT_1.body);
  screen.getByText("Vérifications restantes : 4 sur 5");
  expect(places()[0]).not.toContain("verrouillé");
});

it("correct: says so, with the server's text", async () => {
  await attempt(
    json(200, { ...REPLY, reply: "C'est juste. Pourquoi ?", answer_check: "correct", checks_left: 4 }),
    [VIEW, { ...VIEW, checks_left: 4 }],
  );
  await screen.findByRole("heading", { name: "Réponse juste" });
  screen.getByText("C'est juste. Pourquoi ?");
  screen.getByText("Réponds à cette question pour toi-même : elle n'est pas corrigée ici.");
  // The box is closed, so that answering the question cannot use a check. The answer stays readable.
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Soumettre ma tentative" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Demander un indice" })).toBeNull();
  screen.getByText(TEXT);
  expect(sessionStorage).toHaveLength(0);
  screen.getByText("Vérifications restantes : 4 sur 5");
});

it.each([
  ["not counted", { reply: "Écris ce que tu penses." }],
  ["not checked: the judge failed", { reply: "Je n'ai pas pu vérifier ta réponse." }],
  ["unreadable letter order", { reply: "Je n'arrive pas à lire ton ordre." }],
  ["refusal", { reply: "Je ne peux pas faire ce travail.", refusal: true }],
  ["no checks left", { reply: "Tu as tout utilisé.", refusal: true, checks_left: 0 }],
])("%s: the server's text under a neutral title, the text kept", async (_, fields) => {
  const reply = { ...REPLY, answer_check: "not_checked" as const, ...fields };
  await attempt(json(200, reply), [VIEW, { ...VIEW, checks_left: reply.checks_left ?? 0 }]);
  await screen.findByRole("heading", { name: "Tentative non vérifiée" });
  screen.getByText(fields.reply);
  screen.getByText(`Vérifications restantes : ${reply.checks_left} sur 5`);
  expect(box().value).toBe(TEXT);
});

it("sends an empty attempt: the server answers it", async () => {
  const sent = await open({
    [GET]: [json(200, VIEW)],
    [ATTEMPT]: [json(200, { ...REPLY, reply: "Écris ce que tu penses.", answer_check: "not_checked" })],
  });
  fireEvent.click(submit());
  await screen.findByText("Écris ce que tu penses.");
  expect(sent.find((s) => s.method === "POST")?.body).toBe(JSON.stringify({ text: "" }));
});

it("a hint asked too early: the guiding question, and the box untouched", async () => {
  const sent = await open({
    [GET]: [json(200, VIEW)],
    [HINT]: [json(200, { ...REPLY, reply: "Où bloques-tu ?" })],
  });
  fireEvent.change(box(), { target: { value: TEXT } });
  fireEvent.click(screen.getByRole("button", { name: "Demander un indice" }));
  const title = await screen.findByRole("heading", { name: "Essaie d'abord" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  screen.getByText("Où bloques-tu ?");
  expect(box().value).toBe(TEXT);
  expect(sent.find((s) => s.method === "POST")?.body).toBe("{}");
});

it("a hint unlocked in another window: goes to it in the ladder", async () => {
  await open({
    [GET]: [json(200, VIEW), json(200, AT_1)],
    [HINT]: [json(200, { ...REPLY, reply: `Voici un indice :\n\n${HINT_1.body}`, hint_level: 1 })],
  });
  fireEvent.click(screen.getByRole("button", { name: "Demander un indice" }));
  await waitFor(() => expect(document.activeElement?.textContent).toContain(HINT_1.body));
  expect(screen.queryByText("Essaie d'abord")).toBeNull();
});

it.each([
  ["turn already running", json(409, { error: "turn_in_progress" }), /encore en cours/],
  ["text too long", json(413, { error: "text_too_long" }), /4000 caractères/],
  ["exercise gone", json(404, { error: "unknown_exercise" }), /n'est plus disponible/],
  ["network failure", "down" as const, /Ton texte est toujours là/],
])("%s: an error, the text kept, and the button works again", async (_, answer, message) => {
  const sent = await attempt(answer);
  expect((await screen.findByRole("alert")).textContent).toMatch(message);
  expect(box().value).toBe(TEXT);
  await ready();
  fireEvent.click(submit());
  await waitFor(() => expect(sent.filter((s) => s.method === "POST")).toHaveLength(2));
});

it("after a lost answer, shows the check the server used", async () => {
  await attempt("down", [VIEW, { ...VIEW, checks_left: 4 }]);
  await screen.findByText("Vérifications restantes : 4 sur 5");
});

it("session expired: the sign-in dialog, the text kept under it", async () => {
  await attempt(NO_SESSION);
  await screen.findByRole("dialog", { name: "Ta session a expiré" });
  expect(box().value).toBe(TEXT);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("waits visibly, sends once, and keeps the focus on the button", async () => {
  const { answer, arrive } = late();
  const sent = await open({ [GET]: [json(200, VIEW)], [ATTEMPT]: [answer] });
  const button = submit();
  button.focus();
  fireEvent.click(button);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Demander un indice" }));
  await settle();
  expect(screen.getByRole("status").textContent).toContain("Boussole lit ta tentative");
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("button", { name: "Demander un indice" }).getAttribute("aria-disabled")).toBe(
    "true",
  );
  expect(document.activeElement).toBe(button);
  expect(box().readOnly).toBe(true);
  expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
  arrive(json(200, { ...REPLY, reply: "Écris.", answer_check: "not_checked" }));
  await screen.findByText("Écris.");
  expect(screen.getByRole("status").textContent).toBe("");
  expect(box().readOnly).toBe(false);
});

it("gives up on a turn that never answers", async () => {
  await open({ [GET]: [json(200, VIEW)], [ATTEMPT]: [NEVER] });
  vi.useFakeTimers();
  try {
    fireEvent.click(submit());
    await act(() => vi.advanceTimersByTimeAsync(15_100));
    expect(screen.getByRole("alert").textContent).toMatch(/Ton texte est toujours là/);
  } finally {
    vi.useRealTimers();
  }
});

it("shows HTML in a reply as text", async () => {
  const reply = '<img src="x" onerror="alert(1)"> et <b>gras</b>';
  await attempt(json(200, { ...REPLY, reply, answer_check: "not_checked" }));
  await screen.findByText(reply);
  expect(document.querySelector("main img, main b")).toBeNull();
});

it("goes to the other exercises of the notion and back to the notion", async () => {
  await open({ [GET]: [json(200, VIEW)] });
  await screen.findByText("Exercice 2 sur 3");
  const target = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
  expect(target("Exercice précédent")).toBe("/exercices/X0");
  expect(target("Exercice suivant")).toBe("/exercices/X2");
  expect(target("Revoir la notion")).toBe("/notions/notion.inventee");
});

const quizLink = () => screen.queryByRole("link", { name: "Quiz de la notion" });

it("the last exercise of the notion leads to its quiz", async () => {
  const last = json(200, { id: "notion.inventee", title: "Notion inventée", exercises: ["X0", "X1"] });
  await open({ [GET]: [json(200, VIEW)], "GET /api/notions/notion.inventee": [last] });
  await screen.findByText("Exercice 2 sur 2");
  expect(quizLink()?.getAttribute("href")).toBe("/notions/notion.inventee/quiz");
});

it("an earlier exercise does not show the quiz", async () => {
  await open({ [GET]: [json(200, VIEW)] });
  await screen.findByText("Exercice 2 sur 3");
  expect(quizLink()).toBeNull();
});

it("works without the list of exercises", async () => {
  await open({ [GET]: [json(200, VIEW)], "GET /api/notions/notion.inventee": ["down"] });
  await settle();
  expect(screen.queryByRole("link", { name: "Exercice suivant" })).toBeNull();
  expect(quizLink()).toBeNull();
  submit();
});

it("an unknown exercise: the page-not-found message", async () => {
  fakeApi({ "GET /api/me": [ME], [GET]: [json(404, { error: "unknown_exercise" })] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Page introuvable" });
});

it("offers to try again when the exercise cannot be read", async () => {
  fakeApi({
    "GET /api/me": [ME],
    "GET /api/notions/notion.inventee": [NOTION],
    [GET]: ["down", json(200, VIEW)],
  });
  render(<App invitation={null} />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/ne répond pas/);
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await screen.findByText(VIEW.statement);
});

it("from a first attempt to hint 1, then to a right answer", async () => {
  const right = {
    ...REPLY,
    reply: "C'est juste.",
    hint_level: 1 as const,
    answer_check: "correct" as const,
    checks_left: 3,
  };
  await open({
    [GET]: [json(200, VIEW), json(200, AT_1), json(200, { ...AT_1, checks_left: 3 })],
    [ATTEMPT]: [json(200, WRONG), json(200, right)],
  });
  fireEvent.change(box(), { target: { value: TEXT } });
  fireEvent.click(submit());
  await screen.findByRole("heading", { name: "À revoir" });
  fireEvent.change(box(), { target: { value: "Le fanion est bleu." } });
  await ready();
  fireEvent.click(submit());
  await screen.findByRole("heading", { name: "Réponse juste" });
  expect(screen.queryByRole("heading", { name: "À revoir" })).toBeNull();
  screen.getByText("Vérifications restantes : 3 sur 5");
  expect(places()[0]).toContain(HINT_1.body);
});

const NO_CHECKS =
  "Tu as utilisé toutes tes vérifications pour cet exercice. Tu peux encore relire tes indices et la notion.";

it("no check left when the page opens: says so, with nothing to send", async () => {
  await open({ [GET]: [json(200, { ...AT_1, checks_left: 0 })] });
  screen.getByText(NO_CHECKS);
  expect(screen.queryByRole("button", { name: "Soumettre ma tentative" })).toBeNull();
  expect(screen.queryByText(/Un indice peut se débloquer/)).toBeNull();
});

it("the last check used on a wrong answer: the feedback, the text to copy, nothing to send", async () => {
  await attempt(json(200, { ...WRONG, checks_left: 0 }), [VIEW, { ...AT_1, checks_left: 0 }]);
  await screen.findByRole("heading", { name: "À revoir" });
  screen.getByText(NO_CHECKS);
  expect(box().value).toBe(TEXT);
  expect(box().readOnly).toBe(true);
  expect(screen.queryByRole("button", { name: "Soumettre ma tentative" })).toBeNull();
});

it("says only once that no check is left when the server's refusal already does", async () => {
  await attempt(
    json(200, {
      ...REPLY,
      reply: "Tu as tout utilisé.",
      answer_check: "not_checked",
      refusal: true,
      checks_left: 0,
    }),
    [VIEW, { ...VIEW, checks_left: 0 }],
  );
  await screen.findByText("Tu as tout utilisé.");
  expect(screen.queryByText(NO_CHECKS)).toBeNull();
});

it("does not hold the reply back when reading the ladder takes too long", async () => {
  await open({ [GET]: [json(200, VIEW), NEVER], [ATTEMPT]: [json(200, WRONG)] });
  vi.useFakeTimers();
  try {
    fireEvent.click(submit());
    await act(() => vi.advanceTimersByTimeAsync(3100));
    screen.getByRole("heading", { name: "À revoir" });
  } finally {
    vi.useRealTimers();
  }
});

/** The page again in the same tab, as after a reload. */
async function reopen(user = "u1", id = "X1") {
  cleanup();
  history.replaceState(null, "", `/exercices/${id}`);
  fakeApi({
    "GET /api/me": [me(user)],
    "GET /api/notions/notion.inventee": [NOTION],
    [`GET /api/exercises/${id}`]: [json(200, { ...VIEW, id })],
  });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: `Exercice ${id}` });
}
async function typed() {
  await open({ [GET]: [json(200, VIEW)], "POST /api/auth/logout": [json(200, { ok: true })] });
  fireEvent.change(box(), { target: { value: TEXT } });
}

it("keeps the text through a reload, for this exercise only", async () => {
  await typed();
  await reopen("u1", "X2");
  expect(box().value).toBe("");
  await reopen();
  expect(box().value).toBe(TEXT);
});

it("never shows the text to another account, and removes it from the tab", async () => {
  await typed();
  await reopen("u2");
  expect(box().value).toBe("");
  expect(JSON.stringify({ ...sessionStorage })).not.toContain(TEXT);
  await reopen("u1");
  expect(box().value).toBe("");
});

it("removes the text from the tab on sign-out", async () => {
  await typed();
  expect(sessionStorage).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Menu" }));
  fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
  await screen.findByRole("heading", { name: "Connexion" });
  expect(sessionStorage).toHaveLength(0);
});

async function signIn() {
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
const LOGIN = { "POST /api/auth/login": [json(200, { ok: true })] };

it("loads by itself once the student has signed in again", async () => {
  fakeApi({
    "GET /api/me": [ME],
    "GET /api/notions/notion.inventee": [NOTION],
    [GET]: [NO_SESSION, json(200, VIEW)],
    ...LOGIN,
  });
  render(<App invitation={null} />);
  await screen.findByRole("dialog");
  await signIn();
  await screen.findByText(VIEW.statement);
});

it("reads the ladder again once the student has signed in again, and keeps the text", async () => {
  await open({ [GET]: [json(200, VIEW), json(200, AT_1)], [ATTEMPT]: [NO_SESSION], ...LOGIN });
  fireEvent.change(box(), { target: { value: TEXT } });
  fireEvent.click(submit());
  await screen.findByRole("dialog");
  await signIn();
  await screen.findByText("Vérifications restantes : 4 sur 5");
  expect(box().value).toBe(TEXT);
});

it("a new try removes the old error", async () => {
  const { answer } = late();
  await open({ [GET]: [json(200, VIEW)], [ATTEMPT]: [json(413, { error: "text_too_long" }), answer] });
  fireEvent.click(submit());
  await screen.findByRole("alert");
  await ready();
  fireEvent.click(submit());
  expect(screen.queryByRole("alert")).toBeNull();
});

const openInvitation = () => {
  history.replaceState(null, "", "/exercices/X1#invitation=jeton");
  fireEvent(window, new Event("hashchange"));
};
const backToExercise = async () => {
  act(() => navigate("/exercices/X1"));
  await screen.findByRole("heading", { name: "Exercice X1" });
  expect(box().value).toBe(TEXT);
};

it("keeps the text when the student keeps their account over an invitation", async () => {
  await typed();
  openInvitation();
  fireEvent.click(await screen.findByRole("button", { name: "Garder ce compte" }));
  await backToExercise();
});

it("keeps the text when an invitation is left during an expired session", async () => {
  await open({
    [GET]: [json(200, VIEW)],
    [ATTEMPT]: [NO_SESSION],
    "POST /api/auth/login": [json(200, { ok: true })],
  });
  fireEvent.change(box(), { target: { value: TEXT } });
  fireEvent.click(submit());
  await screen.findByRole("dialog");
  openInvitation();
  fireEvent.click(await screen.findByRole("button", { name: "J'ai déjà un compte" }));
  await signIn();
  await backToExercise();
});

it.each([
  ["a reply", json(200, { ...WRONG, reply: "Encore." })],
  ["an error", json(413, { error: "text_too_long" })],
])("a second click just after %s sends nothing, then the button works again", async (_, answer) => {
  const sent = await attempt(answer);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
  const button = submit();
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(box().readOnly).toBe(false);
  fireEvent.click(button);
  await act(() => new Promise((done) => setTimeout(done, 700)));
  fireEvent.click(button);
  await settle();
  expect(posts(sent)).toBe(1);
  await ready();
  fireEvent.click(button);
  await waitFor(() => expect(posts(sent)).toBe(2));
});

it("a second click just after an early hint request sends nothing", async () => {
  const sent = await open({
    [GET]: [json(200, VIEW)],
    [HINT]: [json(200, { ...REPLY, reply: "Où bloques-tu ?" })],
  });
  const button = screen.getByRole("button", { name: "Demander un indice" });
  fireEvent.click(button);
  await screen.findByText("Où bloques-tu ?");
  fireEvent.click(button);
  fireEvent.click(submit());
  await settle();
  expect(posts(sent)).toBe(1);
  await ready();
  expect(button.getAttribute("aria-disabled")).toBe("false");
});

it("a key held down presses a button once", async () => {
  await open({ [GET]: [json(200, VIEW)] });
  for (const button of [submit(), screen.getByRole("button", { name: "Demander un indice" })]) {
    // False: the browser is told not to click.
    expect(fireEvent.keyDown(button, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(button, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button, { key: "Tab", repeat: true })).toBe(true);
  }
});

it("shows a requested hint in the reply when the ladder cannot be read again", async () => {
  await open({
    [GET]: [json(200, VIEW), "down"],
    [HINT]: [json(200, { ...REPLY, reply: `Voici un indice :\n\n${HINT_1.body}`, hint_level: 1 })],
  });
  fireEvent.click(screen.getByRole("button", { name: "Demander un indice" }));
  const title = await screen.findByRole("heading", { name: "Indice 1" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  screen.getByText(HINT_1.body);
});

it("says so when the account changed and came back: nothing was sent, the text is kept", async () => {
  await attempt(json(409, { error: "account_changed" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Boussole ne répond pas. Réessaie dans un moment.",
  );
  expect(box().value).toBe(TEXT);
});

it("says so when the session came back before its 401 arrived", async () => {
  const { answer, arrive } = late();
  await attempt(answer);
  await settle();
  fireEvent.focus(window);
  await settle();
  arrive(NO_SESSION);
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Boussole ne répond pas. Réessaie dans un moment.",
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(box().value).toBe(TEXT);
});

it("a late right answer leaves a newer text alone", async () => {
  const { answer, arrive } = late();
  await attempt(answer);
  await settle();
  act(() => navigate("/notions/notion.inventee"));
  act(() => navigate("/exercices/X1"));
  await screen.findByRole("heading", { name: "Exercice X1" });
  fireEvent.change(box(), { target: { value: "Une autre idée." } });
  arrive(json(200, { ...REPLY, reply: "C'est juste.", answer_check: "correct" }));
  await settle();
  await reopen();
  expect(box().value).toBe("Une autre idée.");
});

it("works without a saved draft when the browser blocks the storage", async () => {
  // Stubbed first, so that it is restored after the test.
  vi.stubGlobal("sessionStorage", undefined);
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new DOMException("Blocked", "SecurityError");
    },
  });
  await attempt(json(200, { ...REPLY, reply: "C'est juste.", answer_check: "correct" }));
  await screen.findByRole("heading", { name: "Réponse juste" });
});

it("leaves no older draft behind when the storage is full", async () => {
  await typed();
  const real = sessionStorage;
  vi.stubGlobal("sessionStorage", {
    removeItem: (key: string) => real.removeItem(key),
    setItem: () => {
      throw new DOMException("Full", "QuotaExceededError");
    },
  });
  fireEvent.change(box(), { target: { value: "Un texte plus long." } });
  expect(box().value).toBe("Un texte plus long.");
  vi.unstubAllGlobals();
  await reopen();
  expect(box().value).toBe("");
});

it("says whose page it is on every request, reading included", async () => {
  const sent = await attempt(json(200, WRONG), [VIEW, AT_1]);
  await screen.findByRole("heading", { name: "À revoir" });
  const own = sent.filter((s) => s.path !== "/api/me");
  expect(own.filter((s) => s.method === "GET").length).toBeGreaterThan(1);
  expect(own.map((s) => s.user)).toEqual(own.map(() => "u1"));
});

it("cuts the hint only from the end of the reply", async () => {
  const reply = `${HINT_1.body} Et ensuite ?`;
  await attempt(json(200, { ...WRONG, reply }), [VIEW, AT_1]);
  await screen.findByText(reply);
  expect(screen.queryByRole("button", { name: /Indice 1 débloqué/ })).toBeNull();
});

it("moves the focus to each new reply, even the same one again", async () => {
  await attempt(json(200, WRONG), [AT_1]);
  const first = await screen.findByRole("heading", { name: "À revoir" });
  await ready();
  submit().focus();
  fireEvent.click(submit());
  await waitFor(() => expect(document.activeElement?.textContent).toBe("À revoir"));
  expect(document.activeElement).not.toBe(first);
});

const AT_2: ExerciseView = { ...VIEW, hint_level: 2, checks_left: 3, hints: [HINT_1, HINT_2] };
const VISUAL = {
  template: "answer_vs_expected" as const,
  title: "TA RÉPONSE VS L'ATTENDU",
  rows: [{ field: "fanion", answer: "rouge", expected: "texte", ok: false }],
};
const WRONG_2: TutorReply = {
  ...WRONG,
  reply: `Presque.\n\n${HINT_2.body}`,
  hint_level: 2,
  checks_left: 3,
  visual: VISUAL,
};
const comparison = () => screen.queryByRole("list", { name: VISUAL.title });

it("hint 2 with a visual: the comparison in the feedback, the hint in the ladder", async () => {
  await attempt(json(200, WRONG_2), [AT_1, AT_2]);
  const panel = await screen.findByRole("region", { name: "À revoir" });
  expect(within(panel).getByRole("list", { name: VISUAL.title }).textContent).toContain("rouge");
  within(panel).getByText("Presque.");
  within(panel).getByText(/^La forme attendue dit quel type de réponse/);
  within(panel).getByText(/^Cette comparaison disparaît/);
  expect(screen.getAllByText(HINT_2.body)).toHaveLength(1);
  expect(places()).toEqual([
    `Indice 1déjà utilisé${HINT_1.body}`,
    `Indice 2débloqué${HINT_2.body}`,
    LOCKED(3),
  ]);
});

const STEPS = {
  template: "step_stack",
  notion: "notion.inventee",
  title: "PILE",
  min_hint_level: 0,
  chunk_ids: ["notion.inventee/definition-1"],
  steps: [{ stack: [{ tag: "A", text: "Un", tone: "neutral" }], caption: "Un." }],
};
const GAUGE = {
  ...{ template: "gauge", notion: "notion.inventee", title: "JAUGE", min_hint_level: 0 },
  ...{ chunk_ids: ["notion.inventee/definition-1"], limit: 10, unit: "sacs" },
  segments: [{ id: "a", label: "Sac", value: 3, removable: true }],
};
it.each([
  ["no visual", undefined],
  ["a comparison with no row", { ...VISUAL, rows: [] }],
  ["a comparison with an unknown field", { ...VISUAL, inconnu: "bleu" }],
  ["a step stack", STEPS],
  ["a gauge", GAUGE],
])("hint 2 with %s: the written hint alone", async (_, visual) => {
  await attempt(json(200, { ...WRONG_2, visual }), [AT_1, AT_2]);
  const panel = await screen.findByRole("region", { name: "À revoir" });
  within(panel).getByText("Presque.");
  screen.getByText(HINT_2.body);
  expect(panel.textContent).toBe("À revoirPresque.Indice 2 débloqué : le lire");
});

it("the comparison goes away with the next reply, not before", async () => {
  const { answer, arrive } = late();
  await open({ [GET]: [json(200, AT_1), json(200, AT_2)], [ATTEMPT]: [json(200, WRONG_2), "down", answer] });
  fireEvent.click(submit());
  await waitFor(() => expect(comparison()).not.toBeNull());
  await ready();
  fireEvent.click(submit());
  await screen.findByRole("alert");
  expect(comparison()).not.toBeNull();
  await ready();
  fireEvent.click(submit());
  await settle();
  expect(comparison()).not.toBeNull();
  arrive(json(200, { ...REPLY, reply: "Écris.", hint_level: 2, answer_check: "not_checked" }));
  await screen.findByText("Écris.");
  expect(comparison()).toBeNull();
}, 10_000);

it("after a visit to the notion page, the comparison is gone and hint 2 is still there", async () => {
  await attempt(json(200, WRONG_2), [AT_1, AT_2]);
  await waitFor(() => expect(comparison()).not.toBeNull());
  act(() => navigate("/notions/notion.inventee"));
  act(() => navigate("/exercices/X1"));
  await screen.findByText(HINT_2.body);
  expect(comparison()).toBeNull();
});

const CODE = '{ "couleur": "vert" }';
const HINT_3 = { level: 3, body: `Au refuge, le drapeau est vert.\n\n\`\`\`json\n${CODE}\n\`\`\`` };
const AT_3: ExerciseView = { ...AT_2, hint_level: 3, checks_left: 2, hints: [HINT_1, HINT_2, HINT_3] };
const WRONG_3: TutorReply = {
  ...WRONG_2,
  reply: `Encore un effort.\n\n${HINT_3.body}`,
  hint_level: 3,
  checks_left: 2,
};
const example = () => screen.queryByRole("region", { name: "Exemple guidé" });
const exampleTitle = () => screen.getByRole("heading", { name: "Exemple guidé" });
const LADDER_3 = [
  `Indice 1déjà utilisé${HINT_1.body}`,
  `Indice 2déjà utilisé${HINT_2.body}`,
  "Indice 3débloquéLire l'exemple guidé",
];

it.each([
  ["with a comparison", VISUAL],
  ["without one", undefined],
])("hint 3 %s: a worked example in its own card, once, with its code", async (_, visual) => {
  await attempt(json(200, { ...WRONG_3, visual }), [AT_2, AT_3]);
  const panel = await screen.findByRole("region", { name: "À revoir" });
  const card = example() as HTMLElement;
  within(card).getByText(
    "Un autre cas que ton exercice, résolu pas à pas. Sers-t'en comme modèle pour reprendre le tien.",
  );
  expect(within(card).getByRole("group", { name: "Code" }).textContent).toContain(CODE);
  expect(document.body.textContent?.split(CODE)).toHaveLength(2);
  expect(comparison() !== null).toBe(visual !== undefined);
  expect(places()).toEqual(LADDER_3);
  expect(looks()).toEqual(["used", "used", "unlocked"]);
  for (const button of [
    within(panel).getByRole("button", { name: "Exemple guidé débloqué : le lire" }),
    screen.getByRole("button", { name: "Lire l'exemple guidé" }),
  ]) {
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement).toBe(exampleTitle()));
  }
});

it("no worked example before hint 3", async () => {
  await open({ [GET]: [json(200, AT_2)] });
  expect(example()).toBeNull();
  expect(screen.queryByRole("button", { name: /exemple guidé/i })).toBeNull();
});

it("the worked example is still there after a reload, even with no check left", async () => {
  await open({ [GET]: [json(200, { ...AT_3, checks_left: 0 })] });
  expect(example()?.textContent).toContain(CODE);
  expect(places()).toEqual(LADDER_3);
});

it("wrong again at hint 3: sends the student back to the example", async () => {
  await attempt(json(200, WRONG_3), [AT_3]);
  fireEvent.click(await screen.findByRole("button", { name: "Relire l'exemple guidé" }));
  await waitFor(() => expect(document.activeElement).toBe(exampleTitle()));
});

it("keeps the example in the reply when the ladder cannot be read again", async () => {
  await open({ [GET]: [json(200, AT_2), "down"], [ATTEMPT]: [json(200, WRONG_3)] });
  fireEvent.click(submit());
  const panel = await screen.findByRole("region", { name: "À revoir" });
  expect(panel.textContent).toContain(CODE);
  expect(example()).toBeNull();
  expect(screen.queryByRole("button", { name: "Lire l'exemple guidé" })).toBeNull();
});

it("wrong again at hint 3 when the ladder cannot be read again: the example once, in its card", async () => {
  await open({ [GET]: [json(200, AT_3), "down"], [ATTEMPT]: [json(200, WRONG_3)] });
  fireEvent.click(submit());
  const panel = await screen.findByRole("region", { name: "À revoir" });
  expect(document.body.textContent?.split(CODE)).toHaveLength(2);
  expect(example()?.textContent).toContain(CODE);
  within(panel).getByText("Encore un effort.");
  fireEvent.click(within(panel).getByRole("button", { name: "Relire l'exemple guidé" }));
  await waitFor(() => expect(document.activeElement).toBe(exampleTitle()));
});

it("shows the comparison when every row is right: the attempt can still be wrong", async () => {
  const visual = { ...VISUAL, rows: [{ field: "fanion", answer: "bleu", expected: "2 éléments", ok: true }] };
  await attempt(json(200, { ...WRONG_2, visual }), [AT_1, AT_2]);
  await screen.findByRole("heading", { name: "À revoir" });
  expect(comparison()?.textContent).toContain("Juste");
});

it("shows the comparison when the ladder cannot be read again", async () => {
  await open({ [GET]: [json(200, AT_1), "down"], [ATTEMPT]: [json(200, WRONG_2)] });
  fireEvent.click(submit());
  await screen.findByRole("heading", { name: "À revoir" });
  expect(comparison()?.textContent).toContain("rouge");
});

it("the worked example stays after a right answer", async () => {
  const right = { ...REPLY, reply: "C'est juste.", hint_level: 3 as const, answer_check: "correct" as const };
  await attempt(json(200, right), [AT_3]);
  await screen.findByRole("heading", { name: "Réponse juste" });
  expect(example()?.textContent).toContain(CODE);
});
