// How a page reads the API: loading, failure, another try, and a session that expired meanwhile.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { useLoad, Waiting } from "../src/load.tsx";
import { route } from "../src/router.tsx";
import { fakeApi, json, late, ME, NO_SESSION } from "./helpers.ts";

const LOGIN = "POST /api/auth/login";
const DATA = "GET /api/donnee";
const OTHER = "GET /api/autre";
const OK = json(200, { ok: true });
const DOWN = "Boussole ne répond pas. Réessaie dans un moment.";

function Page() {
  const one = useLoad<{ text: string }>("/donnee");
  const two = useLoad<{ text: string }>("/autre");
  if (!one.data || !two.data) return <Waiting loads={[one, two]} />;
  return (
    <p>
      {one.data.text} {two.data.text}
    </p>
  );
}
const open = (answers: Parameters<typeof fakeApi>[0]) => {
  const sent = fakeApi({
    "GET /api/me": [ME],
    [OTHER]: [json(200, { text: "deux" })],
    [LOGIN]: [OK],
    ...answers,
  });
  render(<App invitation={null} routes={[route("/", () => <Page />)]} />);
  return (path: string) => sent.filter((s) => s.path === path).length;
};
const signIn = async () => {
  await screen.findByRole("dialog");
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

it("says it is loading, then shows the page", async () => {
  const { answer, arrive } = late();
  open({ [DATA]: [answer] });
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Chargement…"));
  arrive(json(200, { text: "un" }));
  await screen.findByText("un deux");
});

it("says what failed, and tries again only what failed", async () => {
  const count = open({ [DATA]: ["down", json(200, { text: "un" })] });
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await screen.findByText("un deux");
  expect(count("/api/donnee")).toBe(2);
  expect(count("/api/autre")).toBe(1);
});

it("loads by itself once the student has signed in again", async () => {
  open({ [DATA]: [NO_SESSION, json(200, { text: "un" })] });
  await signIn();
  await screen.findByText("un deux");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("says it is loading, not the old error, once the student has signed in again", async () => {
  const { answer, arrive } = late();
  open({ [DATA]: ["down", answer], "GET /api/me": [ME, NO_SESSION, ME] });
  await screen.findByRole("alert");
  fireEvent.focus(window);
  await signIn();
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Chargement…"));
  expect(screen.queryByRole("alert")).toBeNull();
  arrive(json(200, { text: "un" }));
  await screen.findByText("un deux");
});

it("ignores the late answer to an earlier question", async () => {
  function Two() {
    const [path, setPath] = useState<"/ancien" | "/nouveau">("/ancien");
    const { data } = useLoad<{ text: string }>(path);
    return <button onClick={() => setPath("/nouveau")}>{data?.text ?? "rien"}</button>;
  }
  const { answer, arrive } = late();
  fakeApi({
    "GET /api/me": [ME],
    "GET /api/ancien": [answer],
    "GET /api/nouveau": [json(200, { text: "nouveau" })],
  });
  render(<App invitation={null} routes={[route("/", () => <Two />)]} />);
  fireEvent.click(await screen.findByRole("button", { name: "rien" }));
  await screen.findByRole("button", { name: "nouveau" });
  arrive(json(200, { text: "ancien" }));
  await new Promise((done) => setTimeout(done, 20));
  screen.getByRole("button", { name: "nouveau" });
});

it("keeps what is on screen when reading it again fails", async () => {
  const count = open({ [DATA]: [json(200, { text: "un" }), "down"], "GET /api/me": [ME, NO_SESSION, ME] });
  await screen.findByText("un deux");
  fireEvent.focus(window);
  await signIn();
  await waitFor(() => expect(count("/api/donnee")).toBe(2));
  await new Promise((done) => setTimeout(done, 20));
  screen.getByText("un deux");
});
