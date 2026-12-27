# Spécification design : écrans étudiants de la cabane

Les maquettes de référence sont dans `design/canvas/` (une par écran, format `.dc.html`). Ouvre-les comme du HTML pour lire la mise en page, les couleurs et les textes. **Ne réutilise pas leur runtime** (`support.js`, `<x-dc>`, `DCLogic`) : reconstruis les écrans en composants React.

## Principes

- **Interface en français**, termes techniques en anglais quand c'est l'usage (`tool_use`, schéma JSON).
- **Un écran centré sur la notion.** Questions, glossaire et « Encore bloqué ? Écrire au prof » sont regroupés dans un menu en haut qui s'ouvre et se ferme, pour ne pas nuire à la concentration.
- **Visuel d'abord** : chaque notion s'ouvre sur un gabarit visuel, puis l'idée clé, un exemple sourcé et une vérification rapide.
- **Rétroaction diagnostique**, jamais un simple « bon / mauvais ».
- **Bleu = le harness pédagogique au travail** (effort gate, indices, éléments clés). Rien d'autre ne porte ce bleu.
- **Pas de mur de métriques** côté prof.
- Accessibilité : vrais `<button>`, `<a>`, `<label>`; cibles d'au moins 44 px; contraste du texte d'au moins 4,5:1, du bord des champs d'au moins 3:1.

## Tokens

| Token | Valeur | Usage |
| --- | --- | --- |
| `bg` | `#F5F6F8` | Fond de page |
| `surface` | `#FFFFFF` | Cartes, en-tête |
| `border` | `#E3E6EC` (cartes), `#D5D9E1` (boutons, pastilles) | Bordures |
| `border-field` | `#7D8596` | Bord des champs et des choix du quiz : au moins 3:1 sur `surface` et sur `bg` |
| `ink` | `#14171F` | Texte principal |
| `ink-2` | `#3A3F4B` | Texte courant secondaire |
| `muted` | `#5B6170` | Étiquettes, légendes |
| `accent` | `#2457D6` (hover `#1A3FA3`) | Boutons principaux, harness pédagogique |
| `accent-bg` | `#EAF0FD`, texte `#0F2A75` | Élément clé, indice débloqué |
| `warn-bg` | `#FFF4E5`, texte `#5C2E00` | Rétroaction « à revoir », mode Exercices |
| `ok-bg` | `#E7F5EC`, texte `#145A32` | Réponse juste, « ça tient » |
| `code-bg` | `#14171F`, texte `#E8EAF0` | Blocs de code |
| Polices | Space Grotesk 600 (titres), Inter 400/500/600 (texte), JetBrains Mono (code) | |
| Rayons | 16 px cartes, 10 à 12 px contrôles, 999 px pastilles | |

## Écrans

| # | Fichier de référence | Écran | Points clés |
| --- | --- | --- | --- |
| 1 | `Main.dc.html` | Notion 3, mode Étude | Gabarit Pile pas à pas (4 étapes), « À retenir », exemple JSON avec source, vérification A/B (non comptée), lien vers les exercices, menu repliable |
| 2 | `Exercice.dc.html` | Exercice avant tentative | Énoncé et schéma, zone de tentative, échelle d'indices verrouillée, 3 vérifications |
| 3 | `Indice.dc.html` | Après une 1re tentative incorrecte | Tentative affichée, rétroaction diagnostique, indice 1 débloqué avec sa source, tentative précédente pré-remplie |
| 4 | `Indice2.dc.html` | Après une 2e tentative | Gabarit Réponse vs attendu (seulement à partir de l'indice 2), indice 2, 1 vérification restante |
| 5 | `Notion4.dc.html` | Notion 4, mode Étude | Gabarit Jauge interactif (retirer des passages pour passer sous la limite), valeurs différentes de l'exercice E7 |
| 6 | `Recursion.dc.html` | Autre cours, même gabarit | Démonstration de transportabilité : Pile pas à pas avec la pile d'appels de `fact(3)` |
| 7 | `Quiz.dc.html` | Quiz de maîtrise | 3 questions, « Je ne sais pas » séparé, validation (toutes répondues), correction et explication, renvoi vers la notion si non maîtrisée |

Parcours de la cabane : notion → exercices → indices → quiz de maîtrise → notion suivante.

## Composants React proposés

| Composant | Rôle | Source dans les maquettes |
| --- | --- | --- |
| `AppHeader` | Logo, cours, pastille de mode, menu repliable. Jusqu'à 780 px de large : une seule ligne, sans le nom du cours, et le menu est une icône nommée « Menu ». Jusqu'à 370 px, le logo perd aussi son mot | tous les écrans |
| `ProgressSegments` | Progression par notion ou par exercice. Les compteurs (« Maîtrisées : 0 · … ») sont écrits à l'accueil, sous le nom du cours ; ici, ils sont seulement dans le nom accessible | tous |
| `NotionPage` | Gabarit visuel, « À retenir » (titre, avec l'aiguille de la boussole à la place du « ! » des maquettes), exemple, source, vérification | 1, 5 |
| `StepStack` | Gabarit Pile pas à pas | `Pile.dc.html` |
| `Gauge` | Gabarit Jauge | `Jauge.dc.html` |
| `AnswerVsExpected` | Gabarit Réponse vs attendu | `Comparaison.dc.html` |
| `ExercisePrompt` | Énoncé + bloc de code | 2 |
| `AttemptBox` | Zone de tentative, pré-remplie après un essai | 2, 3, 4 |
| `FeedbackPanel` | Rétroaction diagnostique | 3, 4 |
| `HintLadder` | Indices verrouillés / débloqués / utilisés, vérifications restantes | 2, 3, 4 |
| `QuestionBox` | Question sur l'exercice, à part de la tentative : s'ouvre avec un bouton, n'utilise aucune vérification, ne débloque aucun indice. Seules la dernière question et sa réponse s'affichent | aucune maquette (#88) |
| `MasteryQuiz` | Questions, « Je ne sais pas », correction, résultat | 7 |

## Gabarits visuels : contrat de données

Les gabarits reçoivent uniquement des données validées (voir ADR 0011). Chaque visuel rédigé porte aussi `min_hint_level` (0 : affichable sur la page de notion; sinon, seulement quand l'effort gate a débloqué ce niveau) et `chunk_ids` (les passages d'où viennent ses étiquettes). Voir ADR 0021. Schémas tels qu'utilisés dans les maquettes, sans ces deux champs :

**StepStack**
```json
{
  "template": "step_stack",
  "notion": "agents.tool_calling",
  "title": "CE QUE VOIT LE MODÈLE, ÉTAPE PAR ÉTAPE",
  "steps": [
    {
      "stack": [{ "tag": "USER", "text": "Quelle météo à Montréal ? + schéma de get_weather", "tone": "neutral" }],
      "caption": "Ton app envoie la question et la liste des outils."
    }
  ]
}
```
Chaque étape donne la pile complète (ça permet d'empiler et de dépiler). `tone` : `neutral` ou `accent` (un seul élément clé par étape).

**Gauge**
```json
{
  "template": "gauge",
  "notion": "agents.context_window",
  "title": "BUDGET DE LA REQUÊTE",
  "limit": 32000,
  "unit": "tokens",
  "segments": [
    { "id": "s", "label": "Instructions système", "value": 1000, "removable": false },
    { "id": "p1", "label": "Passage 1", "value": 2000, "removable": true }
  ]
}
```
Message affiché : « Ça dépasse de X » ou « Ça tient : marge de X ». Les couleurs viennent de l'app, pas des données.

**AnswerVsExpected**
```json
{
  "template": "answer_vs_expected",
  "title": "TA RÉPONSE VS LE SCHÉMA",
  "rows": [
    { "field": "city", "answer": "\"Sherbrooke\"", "expected": "texte", "ok": true },
    { "field": "unit", "answer": "\"Fahrenheit\"", "expected": "\"celsius\" | \"fahrenheit\"", "ok": false }
  ]
}
```
Affiché seulement quand l'effort gate a débloqué l'indice 2 ou plus (`min_hint_level` : 2).

## Règles d'interaction

- L'échelle d'indices ne se débloque qu'après une tentative jugée réelle (contrôle de qualité de la tentative).
- Une tentative de type « je sais pas » ou un copier-coller de l'énoncé ne compte pas.
- Le quiz de maîtrise refuse la validation tant qu'une question n'a pas de réponse (« Je ne sais pas » compte comme réponse).
- Un clic ignoré exprès pendant 1 s (contre le double clic) se voit : le bouton, le lien ou le choix est pâle et porte `aria-disabled` ; son contour de focus, noir à ce moment, garde au moins 3:1. Cela vaut après une réponse, sous la correction du quiz, à l'ouverture du quiz et entre l'invitation (ou le nouveau mot de passe) et la connexion. Dans ces deux derniers cas, le clavier fonctionne tout de suite.
- La vérification A/B en mode Étude n'est jamais comptée dans le suivi.
- Les textes d'exemple (météo, Sherbrooke, chiffres) sont fictifs ou tirés du chapitre pilote.
