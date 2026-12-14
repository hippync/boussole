# Boussole : chapitre pilote, la boucle d'agent et les appels d'outils

Dec 11, 2026 · @Hansy

## Objectifs et plan du chapitre

À la fin de ce chapitre, l'étudiant explique ce qui se passe réellement quand un agent IA « agit » : qui décide, qui exécute, ce que le modèle voit à chaque étape, et ce qu'il oublie.

**L'étudiant sera capable de :**

1. Distinguer un modèle (LLM), un workflow et un agent.
2. Tracer une boucle d'agent étape par étape et dire quand elle s'arrête.
3. Écrire un appel d'outil valide à partir d'un schéma JSON, et dire qui l'exécute.
4. Estimer un budget de tokens et expliquer pourquoi plus de contexte n'est pas toujours mieux.
5. Expliquer pourquoi un modèle « oublie » d'une session à l'autre et ce qu'un harness doit stocker.
6. Expliquer ce que fait le retrieval (RAG) et ce qu'il ne fait pas.

**Format pilote :** 6 notions, 10 exercices, environ 2 h de travail. Les notions s'appuient sur des sources primaires (documentation technique et articles de recherche), listées à la fin.

**Prérequis :** savoir lire du JSON et un appel d'API HTTP. Aucune connaissance en apprentissage automatique n'est requise.

## Notion 1 : modèle vs agent

<!-- type: mechanism -->
Un modèle de langage (LLM) reçoit du texte et produit du texte. Il ne lance rien, ne lit aucun fichier et ne garde rien en mémoire entre deux appels. Tout le reste est fait par le code qui l'entoure : le **harness**.

<!-- type: background -->
Anthropic part d'un bloc de base, le *augmented LLM* : un LLM enrichi de retrieval, d'outils et de mémoire. À partir de là, on distingue deux familles de systèmes ([source](https://www.anthropic.com/research/building-effective-agents)) :

- **Workflow :** le LLM et les outils sont orchestrés par des chemins de code prédéfinis. Le développeur décide de l'ordre des étapes.
- **Agent :** le LLM dirige lui-même son processus et son usage des outils. Le modèle décide de la prochaine étape.

Définition courte, reprise par Anthropic plus tard : un agent, ce sont des LLM qui utilisent des outils de façon autonome, en boucle ([source](https://anthropic.com/research/effective-context-engineering-for-ai-agents)).

**À retenir :** agent = modèle + harness + outils. Le modèle propose; le harness exécute, contrôle et décide quand arrêter. La recommandation de départ : choisir la solution la plus simple possible et n'ajouter de la complexité que si elle est nécessaire, ce qui veut souvent dire un workflow plutôt qu'un agent.

**Exemple :** Boussole elle-même est un workflow : le code décide des étapes (garde, effort gate, retrieval, validator); le modèle ne fait qu'écrire la réponse.

## Notion 2 : la boucle d'agent

<!-- type: mechanism -->
Un agent ne planifie pas tout d'avance. Il avance un pas à la fois : le modèle choisit une action, le harness l'exécute, le résultat revient dans le contexte, et le modèle choisit la suite.

<!-- type: background -->
Cette alternance entre raisonnement et action a été formalisée par ReAct : le modèle produit des traces de raisonnement et des actions de façon entrelacée, et les actions lui permettent d'aller chercher de l'information dans une source externe ou un environnement ([source](https://arxiv.org/abs/2210.03629)).

Avec l'API de Claude, la boucle est conduite par l'application ([source](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)) :

1. Envoyer une requête avec la liste des outils et le message de l'utilisateur.
2. Le modèle répond avec `stop_reason: "tool_use"` et un ou plusieurs blocs `tool_use`.
3. L'application exécute chaque outil et met le résultat dans un bloc `tool_result`.
4. Elle renvoie une nouvelle requête : les messages d'origine, la réponse du modèle et les `tool_result`.
5. On recommence à l'étape 2 tant que `stop_reason` vaut `"tool_use"`.

<!-- type: mechanism -->
**Quand la boucle s'arrête :** sur toute autre valeur de `stop_reason`, par exemple `"end_turn"` (réponse finale) ou `"max_tokens"`. Le harness ajoute ses propres garde-fous, comme un nombre maximal d'itérations ([source](https://www.anthropic.com/research/building-effective-agents)).

**Pourquoi un pas à la fois :** à chaque étape, l'agent obtient une « vérité terrain » de l'environnement (résultat d'outil, exécution de code) et peut corriger sa trajectoire.

## Notion 3 : les appels d'outils (tool calling)

Un outil est défini par un nom, une description et un schéma JSON de ses paramètres. Le modèle ne voit que ça : il ne reçoit jamais le code de l'outil, seulement le schéma fourni et le résultat renvoyé ([source](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)).

<!-- type: contrast -->
**Le modèle n'exécute rien.** Il produit une *demande* d'appel : un bloc `tool_use` avec le nom de l'outil, ses arguments et un identifiant. C'est le code de l'application qui extrait cette demande, exécute l'outil, puis renvoie le résultat dans un bloc `tool_result` qui reprend le même `tool_use_id` ([source](https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/overview)).

Exemple de schéma et de demande d'appel :

```json
{
  "name": "get_weather",
  "description": "Donne la météo actuelle d'une ville.",
  "input_schema": {
    "type": "object",
    "properties": {
      "city": { "type": "string" },
      "unit": { "type": "string", "enum": ["celsius", "fahrenheit"] }
    },
    "required": ["city"]
  }
}
```

```json
{ "type": "tool_use", "id": "toolu_01", "name": "get_weather",
  "input": { "city": "Montréal", "unit": "celsius" } }
```

<!-- type: contrast -->
**Deux familles d'outils :** les outils *client* s'exécutent dans l'application (c'est la grande majorité des cas); les outils *serveur*, comme la recherche web, s'exécutent chez le fournisseur du modèle.

**Pourquoi c'est important :** puisque le harness exécute chaque appel, c'est lui qui peut refuser un appel, vérifier les arguments ou limiter les permissions. La sécurité d'un agent se joue dans le harness, pas dans le modèle.

## Notion 4 : la fenêtre de contexte

Le contexte, c'est l'ensemble des tokens donnés au modèle quand il génère une réponse ([source](https://anthropic.com/research/effective-context-engineering-for-ai-agents)). Dans un agent, il contient tout : les instructions système, la définition des outils, l'historique, les résultats d'outils et les documents récupérés. Chacun de ces éléments consomme des tokens.

<!-- type: background -->
**Plus de contexte n'est pas toujours mieux.** Deux constats :

- **Position :** dans « Lost in the Middle », la performance est souvent meilleure quand l'information utile est au début ou à la fin du contexte, et se dégrade nettement quand elle est au milieu, même pour des modèles conçus pour les longs contextes ([source](https://arxiv.org/abs/2307.03172)).
- **Longueur :** plus le contexte s'allonge, moins le modèle retrouve bien l'information qu'il contient, un phénomène appelé *context rot*. Anthropic parle d'un « budget d'attention » : chaque token ajouté en consomme une partie ([source](https://anthropic.com/research/effective-context-engineering-for-ai-agents)).

**Conséquence pour l'ingénieur :** le travail ne consiste pas à tout mettre dans le contexte, mais à choisir le plus petit ensemble d'informations utiles. C'est ce qu'on appelle le *context engineering*.

**Règle de calcul :** avant d'envoyer une requête, additionner système + outils + historique + documents + réponse attendue, et comparer à la limite du modèle.

## Notion 5 : la mémoire

Par défaut, l'API est *stateless* : chaque requête doit contenir tout l'historique de la conversation, et pour continuer, on ajoute la réponse du modèle aux messages ([source](https://platform.claude.com/docs/en/api/messages-examples)). Le modèle ne garde rien entre deux appels. S'il « se souvient » de ce que vous avez dit il y a cinq messages, c'est que le harness a renvoyé ces cinq messages.

<!-- type: contrast -->
**Trois niveaux de mémoire à distinguer :**

| Niveau | Où ça vit | Durée |
| --- | --- | --- |
| Poids du modèle | Appris à l'entraînement | Fixe; ne change pas pendant une conversation |
| Contexte | Les tokens de la requête en cours | Une seule requête |
| Mémoire externe | Base de données, fichiers, notes gérés par le harness | Aussi longtemps que le harness la garde |

<!-- type: mechanism -->
**Quand la conversation devient trop longue**, le harness utilise des techniques comme la *compaction* (résumer l'historique et repartir avec le résumé) ou la prise de notes structurée, où l'agent écrit des notes hors du contexte et les relit plus tard ([source](https://anthropic.com/research/effective-context-engineering-for-ai-agents)).

**Conséquence :** « l'agent se souvient de moi » est toujours une fonctionnalité construite par quelqu'un. Il faut se demander quoi stocker, où, et ce qu'on renvoie au modèle à chaque tour.

## Notion 6 : le retrieval (RAG)

Le RAG (*Retrieval-Augmented Generation*) combine deux mémoires : la mémoire *paramétrique* du modèle (ses poids) et une mémoire *non paramétrique* (un index de documents) interrogée par un retriever. L'article fondateur montre que cette combinaison donne des réponses plus précises et plus factuelles qu'un modèle seul, et rappelle les limites des modèles sans retrieval : difficile de mettre à jour ou de vérifier leurs connaissances ([source](https://arxiv.org/abs/2005.11401)).

<!-- type: mechanism -->
**Ce que fait le RAG :** à chaque requête, le harness cherche les passages les plus pertinents et les place dans le contexte. Le modèle s'appuie dessus pour répondre, et peut les citer.

<!-- type: contrast -->
**Ce qu'il ne fait pas :** il ne modifie pas le modèle. Rien n'est « appris »; si le document n'est pas récupéré à la prochaine requête, le modèle ne le connaît pas. Mettre à jour la connaissance revient à mettre à jour l'index, pas le modèle.

**Bien récupérer :**

- Récupérer peu, mais juste : chaque passage consomme du budget d'attention (notion 4).
- Filtrer par métadonnées (cours, notion) avant de chercher par similarité.
- Placer les passages les plus importants au début ou à la fin plutôt qu'au milieu.
- Pour les agents, charger l'information *au moment où elle est utile*, avec un outil, plutôt que tout précharger ([source](https://anthropic.com/research/effective-context-engineering-for-ai-agents)).

## Idées fausses fréquentes

Ces identifiants sont ceux que le tagger de Boussole attribue aux tentatives des étudiants. Chaque idée fausse est liée à une notion et à au moins un exercice qui la révèle.

| ID | Idée fausse | Ce qui est vrai | Notion | Exercices |
| --- | --- | --- | --- | --- |
| `agent_is_model` | « L'agent, c'est le modèle » | Agent = modèle + harness + outils; le harness exécute et contrôle | 1 | E1 |
| `plans_everything_upfront` | « L'agent planifie toutes les étapes au début » | Il choisit une action à la fois, après chaque résultat | 2 | E2, E3 |
| `model_executes_tool` | « Le modèle exécute l'outil lui-même » | Il produit une demande; l'application exécute | 3 | E4, E5, E6 |
| `reads_context_uniformly` | « Le modèle lit tout le contexte aussi bien » | La position et la longueur dégradent le rappel | 4 | E7, E8 |
| `model_remembers_sessions` | « Le modèle se souvient des sessions passées » | API stateless; seul le harness garde l'historique | 5 | E9 |
| `rag_trains_model` | « Le RAG apprend les documents au modèle » | Le RAG place des passages dans le contexte; le modèle ne change pas | 6 | E10 |

## Exercices

Chaque exercice a une seule bonne réponse, pour que Boussole puisse vérifier la tentative et doser les indices.

**E1 (notion 1).** Une application reçoit « Réserve-moi une salle demain à 14 h ». Le LLM répond par une demande d'appel `book_room`; le serveur vérifie les droits de l'utilisateur, appelle l'API du calendrier, renvoie le résultat; le LLM rédige la confirmation.

- a) Pour chaque action, qui la fait, le modèle ou le harness ? (1) décider d'appeler `book_room`; (2) appeler l'API du calendrier; (3) vérifier les droits; (4) rédiger la confirmation.
- b) Workflow ou agent ? S1 : le code demande au LLM de résumer un courriel, puis appelle toujours un classifieur, puis range le courriel. S2 : le LLM dispose des outils `search`, `read_file` et `run_tests`, et choisit lesquels appeler jusqu'à ce que les tests passent.

**E2 (notion 2).** Question : « Quelle météo à Québec et à Montréal ? » L'outil `get_weather` est disponible, un seul appel par tour. Déroulement : (1) le modèle demande `get_weather` pour Québec; (2) le harness renvoie « −5 °C »; (3) le modèle demande `get_weather` pour Montréal; (4) le harness renvoie « −2 °C »; (5) le modèle répond. Listez, dans l'ordre, les messages contenus dans la requête qui produit l'étape 3.

**E3 (notion 2).** Pour chaque réponse, le harness relance-t-il la boucle ? a) `stop_reason: "tool_use"`, itération 3 sur un maximum de 10. b) `stop_reason: "end_turn"`. c) `stop_reason: "max_tokens"`. d) `stop_reason: "tool_use"`, itération 10 sur un maximum de 10.

**E4 (notion 3).** Avec le schéma `get_weather` de la notion 3, écrivez le champ `input` pour : « Il fait combien à Sherbrooke, en Fahrenheit ? » Puis dites si `{"city": "Sherbrooke", "unit": "F"}` est valide, et pourquoi.

**E5 (notion 3).** Remettez dans l'ordre : A) l'application exécute `get_weather`. B) le modèle renvoie un bloc `tool_use`. C) l'application envoie un `tool_result`. D) l'application envoie la question et la liste des outils. E) le modèle rédige la réponse finale.

**E6 (notion 3).** Le modèle a renvoyé `{"type": "tool_use", "id": "toolu_01", ...}`. Le harness répond avec un message `assistant` contenant `{"type": "tool_result", "tool_use_id": "toolu_02", "content": "−5 °C"}`. Trouvez les deux erreurs.

**E7 (notion 4).** Un modèle accepte 32 000 tokens au total. La requête contient : système 1 500; outils 2 500; historique 18 000; 8 passages de 1 200 tokens; et il faut réserver 2 000 tokens pour la réponse. a) La requête tient-elle ? De combien dépasse-t-elle ? b) Proposez deux corrections et vérifiez qu'au moins une suffit.

**E8 (notion 4).** Un retriever renvoie 20 passages; le seul passage qui contient la réponse arrive en 11e position. Quel est le risque, et quelles sont deux façons de le réduire ?

**E9 (notion 5).** « Hier, j'ai dit à l'agent que j'étudie en génie logiciel. Aujourd'hui, dans une nouvelle session, il ne le sait plus. C'est un bogue du modèle ? » Répondez, puis dites ce que le harness doit stocker et renvoyer pour que l'agent « s'en souvienne ».

**E10 (notion 6).** Question d'un client : « Comment annuler ma réservation ? » Passages disponibles : P1 Politique d'annulation (sujet : annulation); P2 Histoire de l'entreprise; P3 Étapes pour annuler dans l'application (sujet : annulation); P4 Tarifs 2026; P5 Comment créer un compte. a) Quels deux passages récupérer ? b) À la question suivante, le modèle connaît-il encore P1 si on ne le récupère pas de nouveau ?

## Sources

Toutes les affirmations des notions viennent de ces pages, consultées le 11 décembre 2026. Les liens Anthropic décrivent l'API de Claude; les principes (boucle, appels d'outils, contexte stateless) valent pour les autres fournisseurs, avec des noms de champs différents.

| Source | Type | Notions |
| --- | --- | --- |
| [Building effective agents](https://www.anthropic.com/research/building-effective-agents), Anthropic, déc. 2024 | Guide d'ingénierie | 1, 2 |
| [Effective context engineering for AI agents](https://anthropic.com/research/effective-context-engineering-for-ai-agents), Anthropic, 2025 | Guide d'ingénierie | 1, 4, 5, 6 |
| [How tool use works](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works), documentation de Claude | Documentation technique | 2, 3 |
| [Tool use overview](https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/overview), documentation de Claude | Documentation technique | 3 |
| [Messages API, exemples](https://platform.claude.com/docs/en/api/messages-examples), documentation de Claude | Documentation technique | 5 |
| [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629), Yao et al., ICLR 2023 | Article de recherche | 2 |
| [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172), Liu et al., TACL 2024 | Article de recherche | 4 |
| [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401), Lewis et al., NeurIPS 2020 | Article de recherche | 6 |

**Pour la version PDF du cours :** reformulez avec vos propres mots (ce document le fait déjà) et gardez ce tableau comme bibliographie. Aucun passage n'est copié de ces sources.
