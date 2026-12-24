import { screen } from "@testing-library/react";
import { useContext, useState } from "react";
import { errorMessage } from "../src/api.ts";
import { Link } from "../src/router.tsx";
import { ApiContext } from "../src/session.ts";

/** A minimal page where the student types and sends. */
export function Exercise({ id }: { id: string }) {
  const api = useContext(ApiContext);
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
      <button
        onClick={async () => {
          await api("/first", { text });
          await api("/second", { text });
        }}
      >
        Envoyer deux fois
      </button>
      <p>{error}</p>
      <Link to="/exercices/X2">Suivant</Link>
    </main>
  );
}

export const answerField = () => screen.getByLabelText("Réponse") as HTMLTextAreaElement;
