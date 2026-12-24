import { screen } from "@testing-library/react";
import { useState } from "react";
import { api, errorMessage } from "../src/api.ts";
import { Link } from "../src/router.tsx";

/** A page where the student types and sends, as the exercise page will be. */
export function Exercise({ id }: { id: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const send = async () => {
    const result = await api("/exercises/X1/attempts", { text });
    setError(result.ok ? "" : errorMessage(result.error));
  };
  return (
    <main>
      <h1>Exercice {id}</h1>
      <textarea aria-label="Réponse" value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={() => void send()}>Envoyer</button>
      <p>{error}</p>
      <Link to="/exercices/X2">Suivant</Link>
    </main>
  );
}

export const answerField = () => screen.getByLabelText("Réponse") as HTMLTextAreaElement;
