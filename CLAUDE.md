# CLAUDE.md — MonJeuHack

Plateforme **locale et gratuite** d'apprentissage de la cybersécurité (pentest, SOC, sécurité IA), inspirée des fonctionnalités « Pro » de TryHackMe / Hack The Box. Cockpit web split-pane sur `http://127.0.0.1:3000`.

Philosophie : **zéro bullshit, 100 % concret**. Chaque room reproduit une situation réelle d'entreprise, avec du bruit, des fausses pistes et des contraintes métier (scope, preuve reproductible). Ton du contenu : **académique et défensif**, données toujours **factices**.

## Stack

| Couche | Choix |
|---|---|
| Monorepo | pnpm workspaces, Node ≥ 22.16 (24 LTS recommandé) |
| Front | Next.js 16 (App Router) + React 19 + TypeScript strict + Tailwind CSS v4 + react-markdown |
| API | Fastify 5 (`apps/api`), Zod pour toute entrée |
| BDD | SQLite via le module intégré `node:sqlite` (aucune compilation native) + Drizzle ORM, migrations SQL versionnées |
| Contenu | `content/rooms/<slug>/room.yaml` + Markdown, synchronisé en BDD par `pnpm content:sync` |
| Tests | Vitest (unitaires + intégration API via `fastify.inject`), Playwright (E2E cockpit) |
| Terminal (P2) | `@xterm/xterm` ⇄ WebSocket (`@fastify/websocket`, relayé par les rewrites Next) ⇄ `docker exec` TTY via un client Docker Engine écrit en `node:http` (pipe nommé Windows, pas de dockerode ni node-pty) |
| Outils pro (P3) | Émulateurs en TypeScript pur côté API : proxy HTTP vers des cibles simulées, SIEM (langage façon KQL/SPL), lecteur PCAP + filtres façon Wireshark, SAST (règles + suivi de teinte), CVSS 4.0 (moteur officiel porté dans `@mjh/shared`) |
| IA et AD (P4) | Lecteur de traces d'agent / MCP, campagnes adversariales (simulateur déterministe, ou Ollama local facultatif via `fetch`), graphe d'attaque AD en SVG maison (React Flow écarté : aucune dépendance ajoutée) |
| Labs dynamiques (P5) | L'API crée et supprime les cibles d'une room via le même client Docker Engine (`node:http`), depuis une liste fermée d'images construites par `pnpm lab:build` ; cibles HTTP en Node pur, bastion `sshd` sans root |
| Conteneurs | Docker Compose (`docker-compose.yml`) : `api`/`web` ; profil `lab` = AttackBox Kali + cibles sur `lab_net` interne (172.30.66.0/24) |

## Arborescence

```
apps/
  api/            Fastify : routes/, services/ (progression, streak, revue, XP, notes, événements, docker, terminal, command-log, scope-check, proxy, siem, pcap, sast, reports, agent-traces, campaigns, ollama, ad-graph, labs, lab-images, lab-obstacles), emulators/ (moteurs purs : requêtes SIEM, PCAP + filtres, SAST, signaux de trace, chemins AD), sims/ (simulateurs, cibles HTTP, assistant à tester), test/ (solveur, faux moteur Docker)
  web/            Next.js : src/app (dashboard, roadmap, rooms, rooms/[slug] = cockpit, notes, cheatsheet, reports, labs), src/components (cockpit/, tools/ dont KaliTerminal, Cheatsheets, proxy/, Siem, PcapViewer, SastReview, AgentTraceViewer, CampaignLab, AdGraphView, LabPanel ; report/ = calculateur CVSS et éditeur)
packages/
  shared/         Types, constantes et schémas Zod partagés, moteur CVSS 4.0, requêtes HTTP brutes (+ @mjh/shared/flags : hachage Node uniquement)
  db/             Schéma Drizzle, client SQLite (adaptateur node:sqlite), migrations (drizzle/), CLI migrate/reset
  content-sync/   Chargement + validation des rooms (dont jeux de données), synchronisation BDD, CLI hash-flag / check / gen (générateurs de journaux et de captures)
content/
  rooms/<slug>/   room.yaml, brief.md, tasks/*.md (+ *.why.md), artifacts/ (fichiers d'analyse), sim/ (données des simulateurs), siem/ *.jsonl, pcap/ *.pcap, code/, traces/ *.json, graph/ *.json (jeux de données des outils)
  cheatsheets/    Fiches de commandes (<id>.yaml), validées par content:check
  probes/         Sondes des campagnes IA, un fichier par famille, validées par content:check
  skill-tree.yaml Arbre des 7 domaines
labs/
  attackbox/      Dockerfile Kali (utilisateur operator non-root), mjh-hook.sh (journal des commandes), mission/ (fichiers de la room 4)
  targets/<nom>/  Cibles : intranet (Compose, Phase 2) ; statut, jetons, coffre, bastion (lancées par l'API, Phase 5) ; common/ = socle partagé et perturbations
docker/           Dockerfile multi-cibles (api, web)
docs/             ARCHITECTURE.md, ROOM_AUTHORING.md
data/             monjeuhack.db (gitignoré : progression personnelle)
```

## Commandes

```powershell
pnpm install          # dépendances
pnpm bootstrap          # migrations + synchronisation des rooms
pnpm dev              # API (127.0.0.1:4000) + cockpit (127.0.0.1:3000)
pnpm lab:up           # AttackBox + cibles (docker compose --profile lab) ; lab:down / lab:reset / lab:status
pnpm lab:build        # images des labs Phase 5 (statut, jetons, coffre, bastion) ; à relancer après une modification de labs/targets/
pnpm check            # lint + typecheck + tests unitaires/intégration
pnpm e2e              # Playwright (démarre ses propres serveurs sur data/e2e.db)
pnpm content:check    # valider les rooms sans toucher la BDD
pnpm content:hash-flag "MJH{valeur}" trim   # générer un flag haché pour room.yaml
pnpm content:gen      # régénérer les journaux SIEM et la capture PCAP de la room SOC (déterministe)
pnpm db:generate      # nouvelle migration après modification de packages/db/src/schema.ts
pnpm db:reset         # ⚠ efface la progression (confirmation demandée)
docker compose up --build   # variante conteneurisée
```

## Conventions de code

- **TypeScript strict** partout (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`). Pas de `any`.
- Imports internes avec extension `.ts` dans les packages Node ; alias `@/` dans `apps/web`.
- **Toute entrée externe passe par Zod** (corps de requête, paramètres, YAML, JSON en BDD).
- Erreurs API au format unique `{ error: { code, message } }` via `HttpError` (`apps/api/src/errors.ts`).
- Les services reçoivent un `AppContext` (db, config, horloge injectable, profil) : pas d'état global, tout est testable.
- Logique métier pure (streak, revue SM-2, XP, simulateurs) séparée des routes et couverte par des tests unitaires.
- Front : composants clients simples, pas de lib d'état globale ; `useApi` pour charger, `api.post/put` pour écrire.
- Textes d'interface et contenu pédagogique **en français**.
- Le contenu est la source de vérité : ne jamais éditer les tables `rooms/tasks/flags` à la main, modifier `content/` puis `pnpm content:sync`.

## Règles de sécurité locales (non négociables)

1. **Tout écoute sur `127.0.0.1`.** L'API refuse de démarrer sur une autre adresse (sauf `MJH_IN_CONTAINER=1`, où seul le front est publié, en `127.0.0.1:3000`). Jamais `0.0.0.0` côté hôte.
2. **Anti DNS-rebinding** : l'API rejette tout en-tête `Host` inattendu (421).
3. **Anti-CSRF** : toute requête non-GET exige `x-mjh-client: cockpit` (un site tiers déclencherait un preflight CORS refusé). Pas de CORS ouvert.
4. **Aucune exécution arbitraire sur l'hôte.** Les simulateurs de la Phase 1 sont **en mémoire** (système de fichiers virtuel, RAG déterministe) : aucune requête réseau, aucun accès disque hors `content/`. Le terminal (Phase 2) passe exclusivement par `docker exec` (utilisateur `operator`, commande fixe `/bin/bash -i`) dans le seul conteneur nommé `MJH_ATTACKBOX` **et** portant les labels `monjeuhack.managed=true` / `monjeuhack.role=attackbox` ; pour l'AttackBox, l'API ne fait que ping / inspect / start / exec / resize.
4bis. **WebSocket du terminal** : ticket à usage unique (30 s) obtenu par POST (en-tête anti-CSRF), vérification de l'`Origin` (`MJH_WEB_ORIGINS`), 3 sessions max, 30 min d'inactivité max, messages validés par Zod (64 Kio max). `MJH_DOCKER_HOST` n'accepte TCP que sur 127.0.0.1.
4ter. **Journal des commandes** : le hook bash de l'AttackBox émet un marqueur OSC (`ESC ] 6973 ; code ; base64 BEL`) que l'API retire du flux et enregistre dans `command_log` (5000 lignes max, effaçable depuis /cheatsheet). Une commande précédée d'une espace n'est pas journalisée. Toute cible `scope.out` touchée crée un événement `scope_violation`.
4quater. **Outils pro (Phase 3)** : le proxy HTTP n'émet **aucune requête réseau** ; il route la requête brute vers une cible simulée en mémoire choisie par l'en-tête `Host`, après contrôle du `scope` de la room (hors périmètre → statut 0 + événement `scope_violation`). Intruder : 300 requêtes max par attaque, 20 attaques/min ; envoi : 240 requêtes/min. Le SAST lit le code, il ne l'**exécute jamais** (extrait collé : 100 Ko max). SIEM / PCAP / code : jeux de données déclarés dans `room.yaml` (8 Mio max, pas de sortie du dossier de la room), servis par **nom exact**. Les pages HTML des cibles sont rendues via `DOMParser` + liste blanche de balises (jamais `dangerouslySetInnerHTML`, aucun script).
4quinquies. **IA et AD (Phase 4)** : le simulateur, les traces et le graphe AD ne font **aucune requête réseau**. Ollama est le seul appel sortant de l'API : `MJH_OLLAMA_URL` n'accepte que la boucle locale (`host.docker.internal` en plus dans un conteneur), les redirections sont refusées et les modèles « cloud » d'Ollama sont écartés, pour qu'aucune invite ne quitte la machine. Une campagne à la fois, 600 tentatives max (simulateur) ou 120 (Ollama). Les sorties d'un modèle et les traces collées sont affichées en **texte brut**, jamais interprétées. Les sondes ne visent que les assistants déclarés dans `sim/targets.yaml` : pas de cible libre.
4sexies. **Labs dynamiques (Phase 5)** : le navigateur n'envoie qu'un slug de room et des identifiants de scénarios déclarés dans `room.yaml`. L'image vient d'une **liste fermée** (`services/lab-images.ts`), doit exister localement et porter les labels de MonJeuHack ; l'API ne fait ni `pull` ni `build`. Le corps de création est écrit par l'API : `CapDrop ALL`, `no-new-privileges`, lecture seule, 128 Mio, 0,5 CPU, 64 processus, **aucun volume, aucun port publié, aucune commande libre**. Les réseaux créés sont toujours `internal`, et un lab refuse de démarrer si `lab_net` ne l'est pas. L'API ne supprime que ce qui porte `monjeuhack.managed=true`, `monjeuhack.role=lab` **et** `monjeuhack.room=<slug>` ; un conteneur ou un réseau étranger de même nom bloque le démarrage. Une opération à la fois, 20/min. Le socket Docker n'est jamais monté dans un conteneur.
5. Les artefacts ne sont servis que par **nom exact** présent dans la liste du dossier (pas de chemin fourni par le client).
6. Le Markdown est rendu **sans HTML brut** (pas de `rehype-raw`).
7. `lab_net` est `internal: true`. Conteneurs : `cap_drop: [ALL]`, `no-new-privileges`, `read_only`, utilisateur non-root.
8. Flags stockés **hachés** (SHA-256 + sel) ; comparaison à temps constant ; rate-limit sur la soumission. Les fichiers `sim/` et `apps/api/src/test/solutions.ts` contiennent des solutions : ce sont des spoilers.
9. Contenu pédagogique : situations réalistes mais **données fictives**, cibles simulées, explications orientées compréhension et remédiation.

## Roadmap

- [x] **Phase 1 — MVP Cockpit** : dashboard (streak, XP par domaine, heatmap, revue espacée), roadmap, catalogue, cockpit split-pane (brief, scope, tâches, indices progressifs, corrigé après le dernier indice (0 XP), notes Markdown, journal des obstacles, chronomètre, raccourcis), 3 rooms (Recon bruitée, WAF / double encodage, RAG / injection indirecte), Docker Compose.
- [x] **Phase 2 — Terminal Kali réel** : `xterm.js` + WebSocket + `docker exec` sur une AttackBox (Kali, non-root, sans capacités) dans `lab_net` ; table `command_log` (historique, « commandes apprises », détection des sorties de scope) ; 8 cheat-sheets contextuelles (`content/cheatsheets/`, onglet du cockpit + page `/cheatsheet`) ; room 4 « Premier contact » + cible `intranet.lab`.
- [x] **Phase 3 — Émulateurs d'outils pro** : proxy HTTP (navigateur intégré, interception, historique, Repeater, Intruder sniper/bélier, décodeur), SIEM (recherche, histogramme, `stats`/`dc()`/`where`/`sort`/`head`/`table`), analyseur PCAP (filtres façon Wireshark, détail des couches, hexadécimal, suivi de flux TCP, statistiques), revue SAST (15 règles, suivi de teinte, tri vrai/faux positif), rapports de pentest notés en CVSS 4.0 (calculateur, export Markdown, impression, page `/reports`) ; 3 rooms : « La boutique trop confiante » (IDOR / prix client), « Nuit agitée au SOC » (pulvérisation VPN → RDP → exfiltration DNS/HTTP), « Revue de code avant mise en prod » (SAST + rapport) ; migration `0003_pro_tools.sql`.
- [x] **Phase 4 — AI Security & graphe AD** : lecteur de traces d'agent / MCP (arbre, chronologie, signaux, comparaison des définitions d'outils), campagnes adversariales façon Garak/PyRIT (18 sondes en 7 familles, 6 convertisseurs, ASR avec intervalle de confiance, tri des faux positifs, comparaison), Ollama local facultatif, graphe d'attaque AD (plus court chemin, points de passage obligés, simulation de remédiation) ; 3 rooms : « L'agent trop zélé » (empoisonnement d'outil MCP), « Campagne avant mise en service » (mesure et comparaison de trois versions), « Le chemin vers le Tier 0 » ; migration `0004_ai_campaigns.sql`.
- [x] **Phase 5 — Labs dynamiques Docker** : démarrer / arrêter / réinitialiser / adresses IP depuis l'onglet « Lab Docker » et la page `/labs`, liste blanche d'images, scénarios de chaos obligatoires ou facultatifs (service instable, identifiant expiré, pivot), leçon ajoutée au journal quand l'obstacle est rencontré dans le terminal ; 3 rooms : « Le service fantôme », « Le jeton périmé », « Derrière le bastion ». Aucune migration : la colonne `rooms.lab_spec_json`, prévue dès la Phase 1, est maintenant remplie.

## Raccourcis du cockpit

`Alt+1..9` onglets outils (outils de la room, puis Terminal Kali, Cheat-sheet, Rapport) · `Alt+N` notes · `Alt+H` indice suivant · `Ctrl+Entrée` valider (et renvoyer dans le Repeater) · `Alt+P` pause chrono · `Alt+D/R/M/L/C/K/G` navigation (L = Labs, G = Rapports) · `Ctrl+Maj+C` copier dans le terminal · `?` aide.
Dans le terminal, les raccourcis `Alt+…` du cockpit ne sont pas transmis au shell.
(Alt plutôt que Ctrl : `Ctrl+1..9` est réservé par les navigateurs.)
