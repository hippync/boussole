import { AppHeader } from "../components/AppHeader.tsx";
import { Link } from "../router.tsx";

export function NotFound() {
  return (
    <>
      <AppHeader />
      <main className="page">
        <h1>Page introuvable</h1>
        <p>Cette adresse ne mène à aucune page de Boussole.</p>
        <p>
          <Link to="/">Retour à l'accueil</Link>
        </p>
      </main>
    </>
  );
}
