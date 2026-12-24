import { AppHeader } from "../components/AppHeader.tsx";

export function Home() {
  return (
    <>
      <AppHeader />
      <main className="page">
        <h1>Bienvenue dans Boussole</h1>
        <p>Tu es connecté. Ton cours s'affichera ici bientôt.</p>
      </main>
    </>
  );
}
