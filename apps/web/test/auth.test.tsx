// Sign-in, invitation, sign-out: what the student sees for each answer of the /auth routes.
import { act, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { takeInvitation } from "../src/invitation.ts";
import { fakeApi, json, late, ME, me, NO_SESSION } from "./helpers.ts";

const LOGIN = "POST /api/auth/login";
const ACCEPT = "POST /api/auth/invitations/accept";
const DOWN = "Boussole ne répond pas. Réessaie dans un moment.";
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

const LOGOUT = "POST /api/auth/logout";
const OK = json(200, { ok: true });
const BACK = "Revenir à mon invitation";
const HAVE_ACCOUNT = "J'ai déjà un compte";
const NOT_VALID =
  "Ce lien n'est plus valide : il a expiré ou a déjà servi. Si tu as déjà un compte, connecte-toi. Sinon, demande un nouveau lien.";
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const passwordForm = () => screen.findByRole("heading", { name: "Choisis ton mot de passe" });
const signInForm = () => screen.findByRole("heading", { name: "Connexion" });
const home = () => screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
const noWayBack = () => expect(screen.queryByRole("button", { name: BACK })).toBeNull();
const accept = () => {
  type("Mot de passe", "un-mot-de-passe");
  click("Créer mon compte");
};
/** From the invitation to the sign-in page. */
const toSignIn = async () => {
  await passwordForm();
  click(HAVE_ACCOUNT);
  await signInForm();
};
const signOut = async () => {
  click("Menu");
  click("Se déconnecter");
  await signInForm();
};
/** An invitation link opened in the tab where the app already runs. */
const openLink = async (token: string) => {
  location.hash = `invitation=${token}`;
  await waitFor(() => expect(location.href).not.toContain("jeton"));
  await settle();
};
const tokens = (sent: { path: string; body: string }[]) =>
  sent.filter((s) => s.path.endsWith("/accept")).map((s) => (JSON.parse(s.body) as { token: string }).token);

async function signIn() {
  await screen.findByRole("heading", { name: "Connexion" });
  type("Courriel", "lea@exemple.invalid");
  type("Mot de passe", "un-mot-de-passe");
  click("Se connecter");
}

it("signs in, lands on the home page and signs out", async () => {
  const sent = fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [LOGIN]: [json(200, { ok: true })],
    "POST /api/auth/logout": [json(200, { ok: true })],
  });
  render(<App invitation={null} />);
  await signIn();
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  expect(JSON.parse(sent[1]?.body ?? "")).toEqual({
    email: "lea@exemple.invalid",
    password: "un-mot-de-passe",
  });

  click("Menu");
  click("Se déconnecter");
  await screen.findByRole("heading", { name: "Connexion" });
});

it.each([
  ["invalid_credentials", 401, "Courriel ou mot de passe incorrect."],
  ["bad_request", 400, "Remplis tous les champs."],
  ["no_single_course", 409, "Ton compte n'est pas relié à un cours. Écris à la personne qui t'a invité."],
  ["something_new", 500, DOWN],
])("sign-in: %s", async (error, status, message) => {
  fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: [json(status, { error })] });
  render(<App invitation={null} />);
  await signIn();
  expect((await screen.findByRole("alert")).textContent).toBe(message);
});

it("says so when the server cannot be reached at sign-in", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: ["down"] });
  render(<App invitation={null} />);
  await signIn();
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
});

it("does not show the sign-in page when the server cannot be reached at start, and can retry", async () => {
  fakeApi({ "GET /api/me": ["down", ME] });
  render(<App invitation={null} />);
  await screen.findByText(DOWN);
  expect(screen.queryByLabelText("Courriel")).toBeNull();
  click("Réessayer");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("stays signed in, and says so, when sign-out fails", async () => {
  fakeApi({ "GET /api/me": [ME], "POST /api/auth/logout": ["down"] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  click("Menu");
  click("Se déconnecter");
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
  screen.getByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("opens and closes the menu, which holds sign-out only", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} />);
  const menu = await screen.findByRole("button", { name: "Menu" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(menu);
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  expect(document.querySelectorAll("#menu a, #menu button")).toHaveLength(1);
  fireEvent.keyDown(menu, { key: "Escape" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(menu);
  fireEvent.click(menu);
  fireEvent.pointerDown(document.body);
  expect(menu.getAttribute("aria-expanded")).toBe("false");
});

it.each(["/", "//", "//autre.invalid/", "/une/page"])("takes the token out of the address at %s", (path) => {
  history.replaceState(null, "", `${location.origin}${path}#invitation=jeton-invente`);
  const before = history.length;
  expect(takeInvitation()).toBe("jeton-invente");
  expect(location.href).not.toContain("jeton");
  expect(history.length).toBe(before);
  expect(takeInvitation()).toBeNull();
});

it("sends the form once, however many times it is submitted", async () => {
  const { answer, arrive } = late();
  const sent = fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: [answer] });
  render(<App invitation={null} />);
  await signIn();
  click("Se connecter");
  click("Se connecter");
  arrive(json(401, { error: "invalid_credentials" }));
  await screen.findByRole("alert");
  expect(sent.filter((s) => s.path === "/api/auth/login")).toHaveLength(1);
});

it("asks a signed-in student to sign out before using an invitation", async () => {
  const sent = fakeApi({ "GET /api/me": [ME], "POST /api/auth/logout": [json(200, { ok: true })] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  expect(screen.queryByLabelText("Mot de passe")).toBeNull();
  click("Se déconnecter");
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  expect(sent.map((s) => s.path)).toContain("/api/auth/logout");
});

it("can keep the open account instead of the invitation", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  click("Garder ce compte");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("accepts an invitation: the token goes in the body only", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [json(200, { ok: true })] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  type("Mot de passe", "un-mot-de-passe");
  click("Créer mon compte");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  const accept = sent.find((s) => s.path.endsWith("/accept"));
  expect(JSON.parse(accept?.body ?? "")).toEqual({ token: "jeton-invente", password: "un-mot-de-passe" });
  expect(sent.map((s) => s.path).join()).not.toContain("jeton");
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

it("reads an invitation opened in a tab where the app already runs", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  location.hash = "invitation=jeton-invente";
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  expect(location.href).not.toContain("jeton");
});

it("invitation: a password that is too short, then the way to sign-in", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION], [ACCEPT]: [json(400, { error: "weak_password" })] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  type("Mot de passe", "court");
  click("Créer mon compte");
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Choisis un mot de passe d'au moins 10 caractères.",
  );
  click(HAVE_ACCOUNT);
  await signInForm();
  expect(screen.queryByRole("alert")).toBeNull();
  screen.getByRole("button", { name: BACK });
});

it.each([
  ["invalid_invitation", 400, NOT_VALID],
  ["account_exists", 409, "Un compte existe déjà pour cette invitation. Connecte-toi."],
])("invitation refused (%s): the sign-in page says so, with no way back", async (error, status, message) => {
  fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [ACCEPT]: [json(status, { error })],
    [LOGIN]: [OK],
    [LOGOUT]: [OK],
  });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  const title = await signInForm();
  expect(screen.getByRole("alert").textContent).toBe(message);
  expect(document.activeElement).toBe(title);
  noWayBack();
  await signIn();
  await home();
  await signOut();
  // The message was for the student before.
  expect(screen.queryByRole("alert")).toBeNull();
});

it("goes from the invitation to sign-in and back, then creates the account", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [OK], [LOGOUT]: [OK] });
  const logged = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
  history.replaceState(null, "", "/#invitation=jeton-invente");
  render(<App invitation={takeInvitation()} />);
  await passwordForm();
  const before = history.length;
  click(HAVE_ACCOUNT);
  // The focus on the title: a screen reader reads it, and no phone keyboard hides the way back.
  expect(document.activeElement).toBe(await signInForm());
  expect(document.title).toBe("Connexion · Boussole");
  click(BACK);
  expect(document.activeElement).toBe(await passwordForm());
  expect(document.title).toBe("Choisis ton mot de passe · Boussole");
  expect(history.length).toBe(before);
  expect(location.href).not.toContain("jeton");
  expect(JSON.stringify(history.state)).not.toContain("jeton");
  expect(localStorage.length + sessionStorage.length).toBe(0);
  accept();
  await home();
  expect(JSON.stringify(logged.map((spy) => spy.mock.calls.map(String)))).not.toContain("jeton");
  logged.forEach((spy) => spy.mockRestore());
  expect(tokens(sent)).toEqual(["jeton-invente"]);
  await signOut();
  noWayBack();
});

it("a plain sign-in page offers no invitation, and puts the focus in the first field", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation={null} />);
  await signInForm();
  noWayBack();
  expect(document.activeElement).toBe(screen.getByLabelText("Courriel"));
});

it("keeps the way back when sign-in fails, and forgets the invitation once it works", async () => {
  fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [LOGIN]: [json(401, { error: "invalid_credentials" }), "down", OK],
    [LOGOUT]: [OK],
  });
  render(<App invitation="jeton-invente" />);
  await toSignIn();
  for (const message of ["Courriel ou mot de passe incorrect.", DOWN]) {
    await signIn();
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    screen.getByRole("button", { name: BACK });
  }
  await signIn();
  await home();
  await signOut();
  noWayBack();
});

it("forgets the invitation when another tab signed in meanwhile", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION, me("u2")], [LOGOUT]: [OK] });
  render(<App invitation="jeton-invente" />);
  await toSignIn();
  fireEvent.focus(window);
  await home();
  await signOut();
  noWayBack();
});

it("forgets the invitation when the student went back to it while the sign-in was on its way", async () => {
  const login = late();
  const check = late();
  fakeApi({ "GET /api/me": [NO_SESSION, check.answer], [LOGIN]: [login.answer], [LOGOUT]: [OK] });
  render(<App invitation="jeton-invente" />);
  await toSignIn();
  await signIn();
  click(BACK);
  await passwordForm();
  login.arrive(OK);
  await signInForm();
  check.arrive(ME);
  await home();
  await signOut();
  noWayBack();
});

it("forgets the invitation when the student keeps the open account", async () => {
  fakeApi({ "GET /api/me": [ME], [LOGOUT]: [OK] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  click("Garder ce compte");
  await home();
  await signOut();
  noWayBack();
});

it("a second link replaces the first: an empty form, without the old error", async () => {
  const sent = fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [ACCEPT]: [json(400, { error: "weak_password" }), OK],
  });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  await screen.findByRole("alert");
  await openLink("jeton-suivant");
  expect(screen.queryByRole("alert")).toBeNull();
  expect((screen.getByLabelText("Mot de passe") as HTMLInputElement).value).toBe("");
  accept();
  await home();
  expect(tokens(sent)).toEqual(["jeton-invente", "jeton-suivant"]);
});

it("a second link opened on the sign-in page shows its own form", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [OK] });
  render(<App invitation="jeton-invente" />);
  await toSignIn();
  await openLink("jeton-suivant");
  await passwordForm();
  accept();
  await home();
  expect(tokens(sent)).toEqual(["jeton-suivant"]);
});

it.each([
  ["refused", json(400, { error: "invalid_invitation" }), "Choisis ton mot de passe"],
  ["accepted", OK, "Un compte est déjà ouvert"],
])("a late answer about the first link (%s) leaves the second one alone", async (_, answered, title) => {
  const { answer, arrive } = late();
  fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [answer] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  await openLink("jeton-suivant");
  arrive(answered);
  await settle();
  screen.getByRole("heading", { name: title });
  expect(screen.queryByRole("alert")).toBeNull();
});

/** Every control of the form that a click works on. */
const resting = () =>
  [...screen.getAllByRole("button"), screen.getByRole("checkbox")].map(
    (c) => c.getAttribute("aria-disabled") === "true",
  );

it("the second click of a double click does nothing on the form that just opened, which says so", async () => {
  const title = () => screen.getByRole("heading", { level: 1 }).textContent;
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  // From here, time passes only when the test says so.
  vi.useFakeTimers();
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  try {
    expect(resting()).toEqual([false, false, false]);
    await wait(4000);
    click(HAVE_ACCOUNT);
    expect(title()).toBe("Connexion");
    expect(resting()).toEqual([true, true, true]);
    await wait(900);
    pointer(BACK);
    pointer("Se connecter");
    await wait(0);
    expect(title()).toBe("Connexion");
    expect(screen.queryByRole("alert")).toBeNull();
    await wait(100);
    expect(resting()).toEqual([false, false, false]);
    pointer(BACK);
    expect(title()).toBe("Choisis ton mot de passe");
    expect(resting()).toEqual([true, true, true]);
    pointer(HAVE_ACCOUNT);
    expect(title()).toBe("Choisis ton mot de passe");
    // The keyboard is not stopped.
    click(HAVE_ACCOUNT);
    expect(title()).toBe("Connexion");
  } finally {
    vi.useRealTimers();
  }
});

it.each([HAVE_ACCOUNT, BACK])("a held Enter on « %s » does not submit the next form", async (name) => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  if (name === BACK) click(HAVE_ACCOUNT);
  click(name);
  const field = await screen.findByLabelText("Mot de passe");
  // Without the default action, the browser does not submit the form.
  const press = (repeat: boolean) => {
    const event = createEvent.keyDown(field, { key: "Enter", repeat });
    fireEvent(field, event);
    return event.defaultPrevented;
  };
  expect(press(true)).toBe(true);
  expect(press(false)).toBe(false);
});

it("can show the password", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation="jeton-invente" />);
  const field = await screen.findByLabelText("Mot de passe");
  expect(field.getAttribute("type")).toBe("password");
  fireEvent.click(screen.getByLabelText("Afficher le mot de passe"));
  await waitFor(() => expect(field.getAttribute("type")).toBe("text"));
});

it("another fragment in the address leaves the invitation alone", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  location.hash = "autre-chose";
  await settle();
  await passwordForm();
});

const REFUSED = json(400, { error: "invalid_invitation" });
const pointer = (name: string) => fireEvent.click(screen.getByRole("button", { name }), { detail: 1 });

it("says that the invitation is refused even when the first check failed, and sign-in then works", async () => {
  fakeApi({ "GET /api/me": ["down", "down", ME], [ACCEPT]: [REFUSED], [LOGIN]: [OK] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  await signInForm();
  expect(screen.getByRole("alert").textContent).toBe(NOT_VALID);
  await signIn();
  await screen.findByText(DOWN);
  await signIn();
  await home();
});

it.each(["signed out", "expired"])(
  "a refusal that arrives once another account is open says nothing to whoever comes next: %s",
  async (end) => {
    const { answer, arrive } = late();
    fakeApi({ "GET /api/me": [NO_SESSION, me("u2"), NO_SESSION], [ACCEPT]: [answer], [LOGOUT]: [OK] });
    render(<App invitation="jeton-invente" />);
    await passwordForm();
    accept();
    fireEvent.focus(window);
    await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
    arrive(REFUSED);
    await home();
    if (end === "signed out") await signOut();
    else {
      fireEvent.focus(window);
      await screen.findByRole("dialog");
    }
    expect(screen.queryByText(NOT_VALID)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    noWayBack();
  },
);

it("a refusal message goes away when another tab signs in", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION, me("u2")], [ACCEPT]: [REFUSED], [LOGOUT]: [OK] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  await screen.findByText(NOT_VALID);
  fireEvent.focus(window);
  await home();
  await signOut();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  ["no network", "down" as const],
  ["a server error", json(500, { error: "internal" })],
  ["an error that is not JSON", json(502, undefined)],
  ["a success that is not JSON", json(200, undefined)],
])("%s keeps the invitation: trying again works, even after a visit to sign-in", async (_, failure) => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [failure, failure, OK] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
  await passwordForm();
  accept();
  await waitFor(() => expect(tokens(sent)).toHaveLength(2));
  await screen.findByRole("alert");
  await toSignIn();
  click(BACK);
  await passwordForm();
  accept();
  await home();
  expect(tokens(sent)).toEqual(["jeton-invente", "jeton-invente", "jeton-invente"]);
});

it("a click on a sign-in page or an invitation opened directly works at once", async () => {
  fakeApi({
    "GET /api/me": [NO_SESSION],
    [LOGIN]: [json(400, { error: "bad_request" })],
    [ACCEPT]: [json(400, { error: "bad_request" })],
  });
  const { unmount } = render(<App invitation={null} />);
  await signInForm();
  pointer("Se connecter");
  await screen.findByText("Remplis tous les champs.");
  unmount();
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  pointer("Créer mon compte");
  await screen.findByText("Remplis tous les champs.");
});

it("the second click of a double click does nothing on the sign-in page a refusal opens", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION], [ACCEPT]: [REFUSED] });
  render(<App invitation="jeton-invente" />);
  await passwordForm();
  accept();
  await signInForm();
  pointer("Se connecter");
  await settle();
  expect(sent.some((s) => s.path === "/api/auth/login")).toBe(false);
});

it("a refusal that arrives on a sign-in form already on screen does not stop its button", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { answer, arrive } = late();
    fakeApi({
      "GET /api/me": [NO_SESSION],
      [ACCEPT]: [answer],
      [LOGIN]: [json(400, { error: "bad_request" })],
    });
    render(<App invitation="jeton-invente" />);
    await passwordForm();
    accept();
    await toSignIn();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    arrive(REFUSED);
    await screen.findByText(NOT_VALID);
    pointer("Se connecter");
    await screen.findByText("Remplis tous les champs.");
  } finally {
    vi.useRealTimers();
  }
});

it("a click works at once on the sign-in page that « Réessayer » opens", async () => {
  const now = vi.spyOn(performance, "now");
  try {
    now.mockReturnValue(5000);
    fakeApi({ "GET /api/me": ["down", NO_SESSION], [LOGIN]: [json(400, { error: "bad_request" })] });
    render(<App invitation="jeton-invente" />);
    await passwordForm();
    click(HAVE_ACCOUNT);
    await screen.findByText(DOWN);
    now.mockReturnValue(9000);
    click("Réessayer");
    await signInForm();
    pointer("Se connecter");
    await screen.findByText("Remplis tous les champs.");
  } finally {
    now.mockRestore();
  }
});
