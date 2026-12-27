// The quiz page (#86): every outcome of a submission. All content is invented.
import type { CourseView, QuizCorrection, QuizView } from "@boussole/api-types";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { fakeApi, json, late, ME, me, NEVER, NO_SESSION } from "./helpers.ts";

const QUIZ: QuizView = {
  notion_id: "demo.b",
  questions: [
    { id: "q1", text: "Quelle couleur porte le fanion ?", options: ["Rouge", "Vert", "Bleu"] },
    { id: "q2", text: "Qui hisse le fanion ?", options: ["Le mousse", "Le cuisinier"] },
    { id: "q3", text: "Quand le hisser ?", options: ["À midi", "À l'aube"] },
  ],
};
/** Answers sent: Rouge, Le cuisinier, « Je ne sais pas ». */
const CORRECTION: QuizCorrection = {
  notion_id: "demo.b",
  questions: [
    { id: "q1", result: "right", choice: 0, correct: 0, why: "Le rouge se voit de loin." },
    { id: "q2", result: "wrong", choice: 1, correct: 0, why: "C'est la tâche du mousse." },
    { id: "q3", result: "unknown", choice: null, correct: 1, why: "L'aube ouvre la journée." },
  ],
  score: 1,
  total: 3,
  mastered: false,
};
const MASTERED: QuizCorrection = {
  ...CORRECTION,
  questions: CORRECTION.questions.map((q) => ({ ...q, result: "right", choice: q.correct })),
  score: 3,
  mastered: true,
};
const COURSE: CourseView = {
  title: "Cours inventé",
  notions: ["a", "b", "c"].map((x) => ({
    id: `demo.${x}`,
    title: `Notion ${x.toUpperCase()}`,
    prerequisites: [],
    exercise_count: 0,
  })),
};
const GET = "GET /api/quizzes/demo.b";
const POST = "POST /api/quizzes/demo.b/submissions";
type Answers = Parameters<typeof fakeApi>[0];
type Reply = Answers[string][number];

beforeEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/notions/demo.b/quiz");
});
const start = (answers: Answers = {}) => {
  const sent = fakeApi({
    "GET /api/me": [ME],
    "GET /api/course": [json(200, COURSE)],
    [GET]: [json(200, QUIZ)],
    ...answers,
  });
  render(<App invitation={null} />);
  return sent;
};
const title = () => screen.findByRole("heading", { level: 1, name: "Quiz : Notion B" });
const open = async (answers: Answers = {}) => {
  const sent = start(answers);
  await title();
  return sent;
};
const group = (n: number) => screen.getByRole("group", { name: new RegExp(`^Question ${n} sur 3`) });
const radio = (n: number, name: string) => within(group(n)).getByRole("radio", { name }) as HTMLInputElement;
const checked = () =>
  (screen.getAllByRole("radio") as HTMLInputElement[])
    .filter((r) => r.checked)
    .map((r) => r.labels?.[0]?.textContent);
const CHOSEN = ["Rouge", "Le cuisinier", "Je ne sais pas"];
const choose = () => CHOSEN.forEach((name, i) => fireEvent.click(radio(i + 1, name)));
const button = () => screen.getByRole("button", { name: "Valider mes réponses" });
const ready = () =>
  waitFor(() => expect(button().getAttribute("aria-disabled")).toBe("false"), { timeout: 2000 });
const posts = (sent: { method: string }[]) => sent.filter((s) => s.method === "POST").length;
const settle = (ms = 20) => act(() => new Promise((done) => setTimeout(done, ms)));
const submit = async (...replies: Reply[]) => {
  const sent = await open({ [POST]: replies });
  choose();
  fireEvent.click(button());
  return sent;
};
const score = (name = "1 bonne réponse sur 3") => screen.findByRole("heading", { name });
const signIn = () => {
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
};

it("shows the questions with nothing chosen, « Je ne sais pas » after the options, and no correction", async () => {
  await open();
  screen.getByText("Fin de la notion 2 · 3 questions");
  screen.getByText("Quiz de maîtrise");
  expect(document.title).toBe("Quiz : Notion B · Boussole");
  expect(
    within(group(1))
      .getAllByRole("radio")
      .map((r) => (r as HTMLInputElement).labels?.[0]?.textContent),
  ).toEqual(["Rouge", "Vert", "Bleu", "Je ne sais pas"]);
  expect(checked()).toEqual([]);
  expect(document.body.textContent).not.toMatch(/Bonne réponse|Juste|À revoir|Le quiz a changé/);
});

it("draws every option of a question the same way before submitting", async () => {
  await open();
  const options = within(group(1)).getAllByRole("radio").slice(0, 3);
  const drawn = options.map((r) => {
    const label = (r as HTMLInputElement).labels?.[0]?.cloneNode(true) as HTMLElement;
    label.querySelector("span")?.replaceChildren();
    return label.outerHTML;
  });
  expect(new Set(drawn).size).toBe(1);
});

it("sends one answer per question, null for « Je ne sais pas », under the page's account", async () => {
  const sent = await submit(json(200, CORRECTION));
  await score();
  const [post] = sent.filter((s) => s.method === "POST");
  expect(JSON.parse(post?.body ?? "")).toEqual({
    answers: [
      { question_id: "q1", choice: 0 },
      { question_id: "q2", choice: 1 },
      { question_id: "q3", choice: null },
    ],
  });
  expect(post?.user).toBe("u1");
});

it("refuses to submit without every answer: names the questions, marks them and goes to the first", async () => {
  const sent = await open({ [POST]: [json(200, CORRECTION)] });
  fireEvent.click(radio(2, "Le mousse"));
  fireEvent.click(button());
  expect(screen.getByRole("alert").textContent).toBe("Il manque des réponses : questions 1 et 3.");
  expect(document.activeElement).toBe(radio(1, "Rouge"));
  const marked = () =>
    screen.getAllByRole("group").map((g) => g.textContent?.includes("Choisis une réponse, ou"));
  expect(marked()).toEqual([true, false, true]);
  expect(group(1).getAttribute("aria-describedby")).toBe(
    within(group(1)).getByText("Choisis une réponse, ou « Je ne sais pas ».").id,
  );
  expect(checked()).toEqual(["Le mousse"]);
  fireEvent.click(radio(1, "Vert"));
  expect(screen.getByRole("alert").textContent).toBe("Il manque une réponse : question 3.");
  fireEvent.click(button());
  expect(document.activeElement).toBe(radio(3, "À midi"));
  fireEvent.click(radio(3, "Je ne sais pas"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(marked()).toEqual([false, false, false]);
  expect(posts(sent)).toBe(0);
});

it("while sending: says so and freezes the choices", async () => {
  const reply = late();
  await submit(reply.answer);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Boussole corrige ton quiz…"));
  expect(button().getAttribute("aria-disabled")).toBe("true");
  for (const g of screen.getAllByRole("group")) expect((g as HTMLFieldSetElement).disabled).toBe(true);
  reply.arrive(json(200, CORRECTION));
  await score();
});

it("shows the correction in words: verdict, own answer, right answer, explanation", async () => {
  await submit(json(200, CORRECTION));
  const heading = await score();
  await waitFor(() => expect(document.activeElement).toBe(heading));
  const card = (name: string) => screen.getByRole("region", { name });
  const options = (name: string) =>
    within(card(name))
      .getAllByRole("listitem")
      .map((o) => o.textContent);
  const right = "Question 1 sur 3 : Juste";
  expect(options(right)).toEqual(["RougeTa réponseBonne réponse", "Vert", "Bleu"]);
  within(card(right)).getByText("Le rouge se voit de loin.");
  const wrong = "Question 2 sur 3 : À revoir";
  expect(options(wrong)).toEqual(["Le mousseBonne réponse", "Le cuisinierTa réponse"]);
  within(card(wrong)).getByText("C'est la tâche du mousse.");
  const unknown = "Question 3 sur 3 : Tu as répondu «\u00a0Je ne sais pas\u00a0»";
  expect(options(unknown)).toEqual(["À midi", "À l'aubeBonne réponse"]);
  within(card(unknown)).getByText("L'aube ouvre la journée.");
  expect(screen.queryByRole("button", { name: "Valider mes réponses" })).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
});

const hrefs = () =>
  [...screen.getByRole("main").querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
const lastNotion = { "GET /api/course": [json(200, { ...COURSE, notions: COURSE.notions.slice(0, 2) })] };

it("mastered: the next notion comes first", async () => {
  await submit(json(200, MASTERED));
  await score("3 bonnes réponses sur 3");
  screen.getByText("Notion maîtrisée. Tu peux passer à la suivante.");
  expect(hrefs()).toEqual([
    ["Notion 3 : Notion C →", "/notions/demo.c"],
    ["Revoir la notion", "/notions/demo.b"],
  ]);
});

it("not mastered: the notion comes first, the next one stays reachable", async () => {
  await submit(json(200, CORRECTION));
  await score();
  screen.getByText(/pas encore solide.*revois la notion avant de continuer\.$/);
  expect(hrefs()).toEqual([
    ["Revoir la notion", "/notions/demo.b"],
    ["Notion 3 : Notion C →", "/notions/demo.c"],
  ]);
});

it.each([
  [
    MASTERED,
    "3 bonnes réponses sur 3",
    /^Notion maîtrisée\. C'était la dernière du cours : bravo !$/,
    ["Voir toutes les notions", "Revoir la notion"],
  ],
  [
    CORRECTION,
    "1 bonne réponse sur 3",
    /puis revois la notion\.$/,
    ["Revoir la notion", "Voir toutes les notions"],
  ],
])("the last notion of the course: %#", async (correction, name, advice, links) => {
  await open({ ...lastNotion, [POST]: [json(200, correction)] });
  choose();
  fireEvent.click(button());
  await score(name);
  screen.getByText(advice);
  expect(hrefs().map(([text]) => text)).toEqual(links);
});

it("takes the quiz again, starting empty and from the title", async () => {
  const sent = await submit(json(200, CORRECTION), json(200, MASTERED));
  await score();
  screen.getByText("Si tu refais le quiz, c'est ton dernier résultat qui compte.");
  await settle(1100);
  const again = screen.getByRole("button", { name: "Refaire le quiz" });
  again.focus();
  fireEvent.click(again);
  await waitFor(async () => expect(document.activeElement).toBe(await title()));
  expect(checked()).toEqual([]);
  expect(document.body.textContent).not.toMatch(/Bonne réponse|Le rouge se voit de loin/);
  choose();
  fireEvent.click(button());
  await score("3 bonnes réponses sur 3");
  expect(posts(sent)).toBe(2);
});

it.each(["down", json(500, "boom")] as Reply[])(
  "lost answer: says that it may be saved, keeps the choices, sends again: %#",
  async (lost) => {
    const sent = await submit(lost, json(200, CORRECTION));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /peut-être été enregistrées.*Tes choix sont toujours là/,
    );
    expect(checked()).toEqual(CHOSEN);
    await ready();
    fireEvent.click(button());
    await score();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(sent)).toBe(2);
  },
);

it("no answer in time: gives up after 15 s, as a lost answer", async () => {
  await open({ [POST]: [NEVER] });
  choose();
  vi.useFakeTimers();
  try {
    fireEvent.click(button());
    await act(() => vi.advanceTimersByTimeAsync(14_900));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole("alert").textContent).toContain("peut-être été enregistrées");
  } finally {
    vi.useRealTimers();
  }
});

it("an old error leaves the screen while sending again", async () => {
  await submit("down", NEVER);
  await screen.findByRole("alert");
  await ready();
  fireEvent.click(button());
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

const CHANGED = json(400, { error: "invalid_answers" });
const NEW: QuizView = {
  notion_id: "demo.b",
  questions: [{ id: "q1", text: "Quelle forme a le fanion ?", options: ["Carré", "Rond"] }],
};
it("quiz changed meanwhile: shows the new questions, nothing chosen, and the notice takes the focus", async () => {
  await open({ [GET]: [json(200, QUIZ), json(200, NEW)], [POST]: [CHANGED] });
  choose();
  fireEvent.click(button());
  const notice = await screen.findByText(
    /^Le quiz a changé pendant que tu répondais\. Rien n'a été enregistré\./,
  );
  await waitFor(() => expect(document.activeElement).toBe(notice));
  screen.getByText("Quelle forme a le fanion ?");
  expect(screen.queryByText("Qui hisse le fanion ?")).toBeNull();
  expect(checked()).toEqual([]);
});

it("quiz changed, new questions not loaded: keeps the choices, and trying again loads them", async () => {
  await open({ [GET]: [json(200, QUIZ), "down", json(200, NEW)], [POST]: [CHANGED] });
  choose();
  fireEvent.click(button());
  expect((await screen.findByRole("alert")).textContent).toContain("n'ont pas pu être chargées");
  expect(checked()).toEqual(CHOSEN);
  await ready();
  fireEvent.click(button());
  await screen.findByText("Quelle forme a le fanion ?");
});

it("quiz gone when submitting: says so, keeps the choices", async () => {
  await submit(json(404, { error: "unknown_notion" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Ce quiz n'est plus disponible.");
  expect(checked()).toEqual(CHOSEN);
});

it("expired session: the choices are still there after signing in, and can be sent", async () => {
  const sent = await open({
    [POST]: [NO_SESSION, json(200, CORRECTION)],
    "POST /api/auth/login": [json(200, { ok: true })],
  });
  choose();
  fireEvent.click(button());
  await screen.findByRole("dialog");
  await settle();
  expect(document.querySelector("main [role=alert]")).toBeNull();
  signIn();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await settle();
  expect(checked()).toEqual(CHOSEN);
  await ready();
  fireEvent.click(button());
  await score();
  expect(sent.filter((s) => s.path.endsWith("/submissions"))).toHaveLength(2);
});

it("another account opened meanwhile: its page replaces this one, without the choices", async () => {
  await open({ "GET /api/me": [ME, me("u2")], [POST]: [json(409, { error: "account_changed" })] });
  choose();
  fireEvent.click(button());
  await waitFor(() => expect(checked()).toEqual([]));
  await title();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("a double click sends once", async () => {
  const sent = await submit(json(200, CORRECTION));
  fireEvent.click(button());
  await score();
  expect(posts(sent)).toBe(1);
});

it("a second click just after a fast error does not send again", async () => {
  const sent = await submit("down");
  await screen.findByRole("alert");
  fireEvent.click(button());
  await settle();
  expect(posts(sent)).toBe(1);
});

it("a click just after the correction neither leaves the page nor starts the quiz again", async () => {
  await submit(json(200, CORRECTION));
  await score();
  fireEvent.click(screen.getByRole("link", { name: "Revoir la notion" }));
  fireEvent.click(screen.getByRole("button", { name: "Refaire le quiz" }));
  await settle();
  expect(location.pathname).toBe("/notions/demo.b/quiz");
  await score();
  await settle(1100);
  fireEvent.click(screen.getByRole("button", { name: "Refaire le quiz" }));
  await title();
  expect(checked()).toEqual([]);
  expect(screen.getAllByRole("radio").length).toBeGreaterThan(0);
});

it("a held Enter clicks once", async () => {
  await open();
  expect(fireEvent.keyDown(button(), { key: "Enter" })).toBe(true);
  expect(fireEvent.keyDown(button(), { key: "Enter", repeat: true })).toBe(false);
});

it("says it is loading", async () => {
  start({ [GET]: [late().answer] });
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Chargement…"));
});

it.each([GET, "GET /api/course"])("says that the network failed, and tries again: %s", async (path) => {
  start({ [path]: ["down", json(200, path === GET ? QUIZ : COURSE)] });
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await title();
});

it("a notion of the course without a quiz: says so, and leads back to the notion", async () => {
  start({ [GET]: [json(404, { error: "unknown_notion" })] });
  await screen.findByRole("heading", { level: 1, name: "Pas encore de quiz" });
  expect(screen.getByRole("link", { name: "Revoir la notion" }).getAttribute("href")).toBe("/notions/demo.b");
});

it("a notion without a quiz, while the course is still loading: no error yet", async () => {
  const course = late();
  start({ [GET]: [json(404, { error: "unknown_notion" })], "GET /api/course": [course.answer] });
  await screen.findByRole("status");
  await settle();
  expect(screen.queryByRole("alert")).toBeNull();
  course.arrive(json(200, COURSE));
  await screen.findByRole("heading", { level: 1, name: "Pas encore de quiz" });
});

it("a notion the course does not have: says that it does not exist", async () => {
  history.replaceState(null, "", "/notions/a%2Fb/quiz");
  start({ "GET /api/quizzes/a%2Fb": [json(404, { error: "unknown_notion" })] });
  await screen.findByRole("heading", { level: 1, name: "Notion introuvable" });
});

const STATUSES = "GET /api/quizzes";
const statuses = json(200, {
  quizzes: ["a", "b", "c"].map((x) => ({ notion_id: `demo.${x}`, status: "not_taken" })),
});

it("the header counts the new result at once", async () => {
  await open({ [STATUSES]: [statuses], [POST]: [json(200, MASTERED)] });
  screen.getByRole("img", { name: /^Notion 2 sur 3/ });
  await screen.findByRole("img", { name: /Maîtrisées\s: 0 · À consolider\s: 0 · Quiz à faire\s: 3$/ });
  choose();
  fireEvent.click(button());
  await screen.findByRole("img", { name: /Maîtrisées\s: 1 · À consolider\s: 0 · Quiz à faire\s: 2$/ });
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
});

it("statuses not loaded: the quiz can be taken, and nothing is claimed", async () => {
  await open({ [STATUSES]: ["down"], [POST]: [json(200, CORRECTION)] });
  choose();
  fireEvent.click(button());
  await score();
  expect(document.body.textContent).not.toMatch(/Quiz à faire|Maîtrisées/);
});

const CHANGED_NOTICE = /^Le quiz a changé pendant que tu répondais\./;
const expire = async (answers: Answers) => {
  const sent = await open({ "POST /api/auth/login": [json(200, { ok: true })], ...answers });
  choose();
  fireEvent.click(button());
  await screen.findByRole("dialog");
  return sent;
};

it("quiz changed while the session was expired: only the order of the options, yet nothing stays chosen", async () => {
  const [first, ...others] = QUIZ.questions;
  const reordered = { ...QUIZ, questions: [{ ...first, options: ["Vert", "Rouge", "Bleu"] }, ...others] };
  await expire({ [GET]: [json(200, QUIZ), json(200, reordered)], [POST]: [NO_SESSION] });
  signIn();
  const notice = await screen.findByText(CHANGED_NOTICE);
  await waitFor(() => expect(document.activeElement).toBe(notice));
  expect(checked()).toEqual([]);
  expect(within(group(1)).getAllByRole("radio")[0]).toBe(radio(1, "Vert"));
});

it("same quiz after signing in again: no notice", async () => {
  const sent = await expire({ [POST]: [NO_SESSION] });
  signIn();
  await waitFor(() => expect(sent.filter((s) => s.path === "/api/quizzes/demo.b")).toHaveLength(2));
  await settle();
  expect(checked()).toEqual(CHOSEN);
  expect(screen.queryByText(CHANGED_NOTICE)).toBeNull();
});

it("quiz changed: the new questions are not marked as missing", async () => {
  await open({ [GET]: [json(200, QUIZ), json(200, NEW)], [POST]: [CHANGED] });
  fireEvent.click(button());
  screen.getByRole("alert");
  choose();
  fireEvent.click(button());
  await screen.findByText(CHANGED_NOTICE);
  expect(document.body.textContent).not.toMatch(/Il manque|Choisis une réponse/);
});

it("session expired while reading the changed quiz: no error, then the new questions", async () => {
  await expire({ [GET]: [json(200, QUIZ), NO_SESSION, json(200, NEW)], [POST]: [CHANGED] });
  await settle();
  expect(document.querySelector("main [role=alert]")).toBeNull();
  signIn();
  await screen.findByText("Quelle forme a le fanion ?");
  await screen.findByText(CHANGED_NOTICE);
  expect(checked()).toEqual([]);
});

const disabled = (controls: HTMLElement[]) => controls.map((c) => c.getAttribute("aria-disabled") === "true");

it("the correction: its links and its button say that they rest, keep their place, and then work", async () => {
  await submit(json(200, CORRECTION));
  await score();
  const after = within(screen.getByRole("region", { name: "Et maintenant ?" }));
  const controls = () => [...after.getAllByRole("link"), after.getByRole("button")];
  expect(disabled(controls())).toEqual([true, true, true]);
  expect(controls().every((c) => c.tabIndex === 0)).toBe(true);
  fireEvent.click(after.getByRole("link", { name: "Revoir la notion" }));
  expect(location.pathname).toBe("/notions/demo.b/quiz");
  const [link] = controls();
  link?.focus();
  await settle(1100);
  expect(disabled(controls())).toEqual([false, false, false]);
  expect(document.activeElement).toBe(link);
  fireEvent.click(after.getByRole("link", { name: "Revoir la notion" }));
  expect(location.pathname).toBe("/notions/demo.b");
});

it("the correction of the last notion: the way to all notions rests too", async () => {
  history.replaceState(null, "", "/notions/demo.c/quiz");
  const last = { notion_id: "demo.c" };
  start({
    "GET /api/quizzes/demo.c": [json(200, { ...QUIZ, ...last })],
    "POST /api/quizzes/demo.c/submissions": [json(200, { ...MASTERED, ...last })],
  });
  await screen.findByRole("heading", { level: 1, name: "Quiz : Notion C" });
  choose();
  fireEvent.click(button());
  await score("3 bonnes réponses sur 3");
  const all = screen.getByRole("link", { name: "Voir toutes les notions" });
  expect(disabled([all])).toEqual([true]);
  await settle(1100);
  expect(disabled([all])).toEqual([false]);
});

it.each(["opened", "taken again", "changed"])("the options say that they rest: quiz %s", async (how) => {
  if (how === "opened") await open();
  else if (how === "taken again") {
    await submit(json(200, CORRECTION));
    await score();
    await settle(1100);
    fireEvent.click(screen.getByRole("button", { name: "Refaire le quiz" }));
    await title();
  } else {
    await open({ [GET]: [json(200, QUIZ), json(200, NEW)], [POST]: [CHANGED] });
    await settle(1100);
    choose();
    fireEvent.click(button());
    await screen.findByText(CHANGED_NOTICE);
  }
  expect(new Set(disabled(screen.getAllByRole("radio")))).toEqual(new Set([true]));
  await settle(1100);
  expect(new Set(disabled(screen.getAllByRole("radio")))).toEqual(new Set([false]));
});

/** A real click counts its clicks; the click a browser makes for a key counts none. */
const pointer = (target: HTMLElement) => fireEvent.click(target, { detail: 1 });

it("opens empty: a second click just after opening chooses nothing, a key does", async () => {
  await open();
  pointer(radio(1, "Vert"));
  pointer(screen.getByText("Le mousse"));
  expect(checked()).toEqual([]);
  expect((group(1) as HTMLFieldSetElement).disabled).toBe(false);
  fireEvent.click(radio(1, "Rouge"));
  expect(checked()).toEqual(["Rouge"]);
  await settle(1100);
  pointer(screen.getByText("Le mousse"));
  expect(checked()).toEqual(["Rouge", "Le mousse"]);
});

it("taken again: a second click just after chooses nothing", async () => {
  await submit(json(200, CORRECTION));
  await score();
  await settle(1100);
  pointer(screen.getByRole("button", { name: "Refaire le quiz" }));
  await title();
  pointer(radio(1, "Vert"));
  expect(checked()).toEqual([]);
});

it("quiz changed: a second click just after chooses nothing in the new questions", async () => {
  await open({ [GET]: [json(200, QUIZ), json(200, NEW)], [POST]: [CHANGED] });
  await settle(1100);
  choose();
  fireEvent.click(button());
  await screen.findByText(CHANGED_NOTICE);
  pointer(screen.getByText("Carré"));
  expect(checked()).toEqual([]);
});

it("request the server cannot read: the general message, not the one of the sign-in form", async () => {
  await submit(json(400, { error: "bad_request" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Boussole ne répond pas. Réessaie dans un moment.",
  );
  expect(checked()).toEqual(CHOSEN);
});

it("quiz changed while the session was expired: an old error does not stay beside the new questions", async () => {
  await open({
    "GET /api/me": [ME, NO_SESSION, ME],
    "POST /api/auth/login": [json(200, { ok: true })],
    [GET]: [json(200, QUIZ), json(200, NEW)],
    [POST]: ["down"],
  });
  choose();
  fireEvent.click(button());
  await screen.findByRole("alert");
  fireEvent.focus(window);
  await screen.findByRole("dialog");
  signIn();
  await screen.findByText(CHANGED_NOTICE);
  expect(screen.queryByRole("alert")).toBeNull();
});
