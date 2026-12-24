import { AppHeader } from "../components/AppHeader.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { Link } from "../router.tsx";
import "./NotFound.css";

export function NotFound() {
  return (
    <>
      <AppHeader />
      <main className="page">
        <PageTitle>Page introuvable</PageTitle>
        <p>Cette adresse ne mène à aucune page de Boussole.</p>
        <p>
          <Link to="/" className="back-home">
            Retour à l'accueil
          </Link>
        </p>
      </main>
    </>
  );
}
