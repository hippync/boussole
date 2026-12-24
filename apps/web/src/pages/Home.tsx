import { AppHeader } from "../components/AppHeader.tsx";
import { PageTitle } from "../components/PageTitle.tsx";

export function Home() {
  return (
    <>
      <AppHeader />
      <main className="page">
        <PageTitle>Bienvenue dans Boussole</PageTitle>
        <p>Tu es connecté. Ton cours s'affichera ici bientôt.</p>
      </main>
    </>
  );
}
