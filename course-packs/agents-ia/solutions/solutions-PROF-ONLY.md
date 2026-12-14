# Solutions, chapitre pilote (PROF SEULEMENT)

> Magasin caché : ce fichier ne doit jamais être indexé dans le retriever des étudiants. Seul le validateur (vérification de fuite) et la vue prof y ont accès.


Cette section va dans le magasin caché : le retriever des étudiants ne doit jamais la voir. Pour chaque exercice : la réponse, l'échelle d'indices (1 à 3) utilisée par l'effort gate, et l'idée fausse à étiqueter en cas d'erreur typique.

| Ex. | Réponse | Indice 1 | Indice 2 | Indice 3 | Si erreur |
| --- | --- | --- | --- | --- | --- |
| E1 | a) (1) modèle; (2), (3) harness; (4) modèle. b) S1 workflow, S2 agent | Qui peut faire un appel réseau ? | Le modèle produit du texte; qui transforme ce texte en action ? | Dans S2, qui choisit le prochain outil ? | `agent_is_model` |
| E2 | Système et outils, puis : message user (la question); message assistant (`tool_use` Québec); message user (`tool_result` « −5 °C », même `tool_use_id`) | L'API garde-t-elle l'historique ? | Que doit contenir la requête pour que le modèle sache que Québec est fait ? | Comptez les messages produits avant l'étape 3 | `plans_everything_upfront` ou `model_remembers_sessions` |
| E3 | a) oui. b) non, réponse finale. c) non, réponse coupée à gérer. d) non, la limite du harness l'arrête | Quelle valeur signifie « je demande un outil » ? | Qui fixe le maximum d'itérations ? | Seul `tool_use` relance, sauf si une limite du harness s'applique | `plans_everything_upfront` |
| E4 | `{"city": "Sherbrooke", "unit": "fahrenheit"}`. Non : « F » n'est pas dans l'`enum` | Quels champs le schéma demande-t-il ? | Regardez les valeurs permises pour `unit` | Une `enum` n'accepte que ses valeurs exactes | `model_executes_tool` si l'étudiant pense que l'outil « comprendra » |
| E5 | D, B, A, C, E | Qu'est-ce qui doit exister avant que le modèle puisse demander un outil ? | Qui peut exécuter `get_weather` ? | Le modèle parle deux fois : une demande, puis la réponse | `model_executes_tool` |
| E6 | 1) `tool_use_id` doit être `toolu_01`. 2) Le `tool_result` va dans un message `user`, pas `assistant` | Comparez les identifiants | Qui produit le résultat : le modèle ou l'application ? | Le résultat vient de l'application, donc du côté user | `model_executes_tool` |
| E7 | a) Non : 33 600 tokens, 1 600 de trop. b) Retirer 2 passages : 31 200, ça passe. Compacter l'historique à 6 000 : 21 600, ça passe | Additionnez les cinq postes | Les passages : 8 × 1 200 = 9 600 | Quel poste peut-on réduire sans perdre l'essentiel ? | `reads_context_uniformly` si « on prend un modèle plus grand » est la seule correction |
| E8 | Risque : rappel plus faible au milieu du contexte. Corrections : reranker et placer le bon passage au début ou à la fin; récupérer moins de passages | La position compte-t-elle ? | Relisez « Lost in the Middle » | Où l'information est-elle le mieux utilisée ? | `reads_context_uniformly` |
| E9 | Pas un bogue : l'API est stateless. Le harness stocke le fait (programme d'études) dans une mémoire externe et le renvoie au début de chaque session | Où vit l'historique d'hier ? | Que reçoit le modèle à la première requête d'aujourd'hui ? | Distinguez poids, contexte et mémoire externe | `model_remembers_sessions` |
| E10 | a) P1 et P3. b) Non : il faut le récupérer de nouveau | Quels passages parlent d'annulation ? | Le RAG change-t-il le modèle ? | Que contient le contexte de la requête suivante ? | `rag_trains_model` |

