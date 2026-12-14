import { describe, expect, it } from "vitest";
import { Chunk, proposeChunks } from "../src/index.ts";

const chapter = `# Chapitre

## Objectifs et plan du chapitre

Ce paragraphe ne doit pas devenir un passage.

## Notion 1 : modèle vs agent

Un agent, c'est un modèle plus un harness.

Avec l'API, la boucle suit ces étapes :

1. Envoyer une requête.
2. Exécuter l'outil.

**À retenir :** agent = modèle + harness + outils.

**Pourquoi un pas à la fois :** l'agent voit le résultat avant de choisir.

**Conséquence :** la mémoire est construite par le harness.

**Règle de calcul :** additionner système + outils + historique.

**Bien récupérer :**

- Récupérer peu, mais juste.

## Notion 2 : les appels d'outils

Exemple de schéma :

\`\`\`json
{
  "name": "get_weather",

  "input_schema": {}
}
\`\`\`

**Le modèle n'exécute rien.** Il produit une demande.

**Exemple :** Boussole est un workflow.

## Idées fausses fréquentes

Ces identifiants sont ceux du tagger.

| ID | Idée fausse | Ce qui est vrai | Notion | Exercices |
| --- | --- | --- | --- | --- |
| \`agent_is_model\` | « L'agent, c'est le modèle » | Le harness exécute | 1 | E1 |
| \`model_executes_tool\` | « Le modèle exécute l'outil » | L'application exécute | 2 | E2 |

## Exercices

Chaque exercice a une seule bonne réponse.

**E1 (notion 1).** Qui fait chaque action ?

- a) décider d'appeler l'outil
- b) appeler l'API

**E2 (notion 2).** Remettez dans l'ordre.

## Sources

Toutes les affirmations viennent de ces pages.
`;

const pack = {
  notions: [
    { id: "agents.model_vs_agent", source: "hors_cours" as const },
    { id: "agents.tool_calling", source: "prof" as const },
  ],
  exercises: [
    { id: "E1", notion: "agents.model_vs_agent" },
    { id: "E2", notion: "agents.tool_calling" },
  ],
};

const chunks = proposeChunks(chapter, pack);
const byId = (id: string) => chunks.find((c) => c.id === id);

describe("proposeChunks", () => {
  it("proposes chunks that pass the chunk schema", () => {
    for (const chunk of chunks) expect(Chunk.safeParse(chunk).success).toBe(true);
  });

  it("makes one chunk per paragraph of a notion, keeping a list with its lead sentence", () => {
    expect(byId("agents.model_vs_agent/definition-1")).toMatchObject({
      notion: "agents.model_vs_agent",
      type: "definition",
      source: "hors_cours",
      section: "Notion 1 : modèle vs agent",
      text: "Un agent, c'est un modèle plus un harness.",
    });
    expect(byId("agents.model_vs_agent/procedure-1")?.text).toBe(
      "Avec l'API, la boucle suit ces étapes :\n\n1. Envoyer une requête.\n2. Exécuter l'outil.",
    );
  });

  it("calls numbered steps, a rule or good practice a procedure", () => {
    expect(byId("agents.model_vs_agent/procedure-1")?.text).toMatch(
      /^Avec l'API, la boucle suit ces étapes :/,
    );
    expect(byId("agents.model_vs_agent/procedure-2")?.text).toMatch(/^\*\*Règle de calcul/);
    expect(byId("agents.model_vs_agent/procedure-3")?.text).toBe(
      "**Bien récupérer :**\n\n- Récupérer peu, mais juste.",
    );
  });

  it("calls « À retenir » a summary, and « Pourquoi » or « Conséquence » a rationale", () => {
    expect(byId("agents.model_vs_agent/summary-1")?.text).toMatch(/^\*\*À retenir/);
    expect(byId("agents.model_vs_agent/rationale-1")?.text).toMatch(/^\*\*Pourquoi/);
    expect(byId("agents.model_vs_agent/rationale-2")?.text).toMatch(/^\*\*Conséquence/);
  });

  it("never splits a code block, and calls the chunk an example", () => {
    const example = byId("agents.tool_calling/example-1");
    expect(example?.source).toBe("prof");
    expect(example?.text).toMatch(
      /^Exemple de schéma :\n\n```json\n\{\n {2}"name": "get_weather",\n\n {2}"input_schema"/,
    );
    expect(example?.text).toMatch(/```$/);
    expect(byId("agents.tool_calling/definition-1")?.text).toBe(
      "**Le modèle n'exécute rien.** Il produit une demande.",
    );
  });

  it("calls a paragraph starting with a bold « Exemple » an example", () => {
    expect(byId("agents.tool_calling/example-2")?.text).toBe("**Exemple :** Boussole est un workflow.");
  });

  it("makes one pitfall per misconception row, with the table header", () => {
    const pitfall = byId("agents.tool_calling/pitfall-1");
    expect(pitfall).toMatchObject({
      misconception: "model_executes_tool",
      section: "Idées fausses fréquentes",
    });
    expect(pitfall?.text).toContain("| ID | Idée fausse | Ce qui est vrai | Notion | Exercices |");
    expect(pitfall?.text).toContain("`model_executes_tool`");
    expect(pitfall?.text).not.toContain("agent_is_model");
  });

  it("makes one exercise chunk per exercise, on the exercise's notion", () => {
    expect(byId("agents.model_vs_agent/exercise-1")?.text).toBe(
      "**E1 (notion 1).** Qui fait chaque action ?\n\n- a) décider d'appeler l'outil\n- b) appeler l'API",
    );
    expect(byId("agents.tool_calling/exercise-1")?.text).toBe("**E2 (notion 2).** Remettez dans l'ordre.");
  });

  it("leaves out the plan, section introductions and sources", () => {
    const all = chunks.map((c) => c.text).join("\n");
    expect(all).not.toMatch(
      /ne doit pas devenir|identifiants sont|seule bonne réponse|affirmations viennent/,
    );
    expect(chunks).toHaveLength(14);
  });
});

describe("proposeChunks with author marks", () => {
  const outline = { notions: [{ id: "agents.rag", source: "hors_cours" as const }], exercises: [] };
  const propose = (body: string) => proposeChunks(`## Notion 1 : le RAG\n\n${body}\n`, outline);

  it("takes the type from a mark on the line above a paragraph, and leaves the mark out", () => {
    const chunks = propose(
      "<!-- type: contrast -->\n**Ce qu'il ne fait pas :** il ne modifie pas le modèle.",
    );
    expect(chunks).toEqual([
      expect.objectContaining({
        id: "agents.rag/contrast-1",
        type: "contrast",
        text: "**Ce qu'il ne fait pas :** il ne modifie pas le modèle.",
      }),
    ]);
  });

  it("lets a mark win over the opening-word rules, and keeps the rules when there is no mark", () => {
    const chunks = propose(
      "<!-- type: mechanism -->\n**Quand la boucle s'arrête :** sur end_turn.\n\n**À retenir :** un pas.",
    );
    expect(chunks.map((c) => c.type)).toEqual(["mechanism", "summary"]);
  });

  it("applies a mark that stands alone to the next paragraph", () => {
    expect(propose("<!-- type: background -->\n\nReAct entrelace raisonnement et action.")[0]?.type).toBe(
      "background",
    );
  });

  it.each(["anecdote", "pitfall", "exercise"])("refuses a mark of type %s", (type) => {
    expect(() => propose(`<!-- type: ${type} -->\nUn paragraphe.`)).toThrow(new RegExp(type));
  });
});
