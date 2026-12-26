import { useContext, useEffect } from "react";
import { AppHeader } from "../components/AppHeader.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { Link } from "../router.tsx";
import { NothingKeptContext } from "../session.ts";
import "./NotFound.css";

/** An unknown address, or something the student's course does not have. */
export function NotFound({
  title = "Page introuvable",
  text = "Cette adresse ne mène à aucune page de Boussole.",
}) {
  const setNothingKept = useContext(NothingKeptContext);
  useEffect(() => {
    setNothingKept(true);
    return () => setNothingKept(false);
  }, [setNothingKept]);
  return (
    <>
      <AppHeader />
      <main className="page">
        <PageTitle>{title}</PageTitle>
        <p>{text}</p>
        <p>
          <Link to="/" className="back-home">
            Retour à l'accueil
          </Link>
        </p>
      </main>
    </>
  );
}
