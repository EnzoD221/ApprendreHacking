# MonJeuHack : architecture et plan de la Phase 1

> Statut : **validé le 2026-12-20**, Phase 1 implémentée. Écarts avec le plan initial : raccourcis en `Alt+…` (les navigateurs réservent `Ctrl+1..9`), pas de `@fastify/cors` (protection par en-tête client + contrôle du Host), table `daily_activity` en secondes.

---

## 0. Décisions d'architecture (résumé)

| Sujet | Choix proposé | Pourquoi |
|---|---|---|
| Organisation | **Monorepo pnpm workspaces** | Un seul `git`, types partagés front/back, scripts uniques. |
| Frontend | **Next.js (App Router) + TypeScript strict + Tailwind CSS v4** | Demandé ; App Router = layouts imbriqués pour le cockpit. |
| Backend | **Fastify (Node 24 LTS) + `@fastify/websocket` + `dockerode`** | Un seul langage (TS) partout, WebSocket natif, pilotage Docker via socket. FastAPI aurait imposé un 2ᵉ écosystème. |
| BDD | **SQLite + Drizzle ORM + `node:sqlite`** (module intégré à Node) | Zéro service, zéro compilation native (better-sqlite3 abandonné : échec d'installation sans Build Tools sous Windows), migrations SQL lisibles. |
| Validation | **Zod** (schémas partagés dans `packages/shared`) | Une seule source de vérité pour l'API, les contenus de rooms et le front. |
| Contenu pédagogique | **Fichiers `room.yaml` + Markdown** dans `content/rooms/`, synchronisés en BDD par un script | Le contenu est versionné dans Git ; la BDD ne stocke que l'état et la progression. |
| Flags | Stockés **hachés** (SHA-256 + sel par room), jamais en clair | Ouvrir `room.yaml` ou la BDD ne spoile pas la réponse. |
| Terminal (Phase 2) | `xterm.js` ⇄ WebSocket ⇄ **`docker exec` attaché (TTY)** sur l'AttackBox | Pas de `node-pty` natif sur Windows, aucun shell ouvert sur l'hôte. |
| Labs | Docker Compose, réseau **`lab_net` `internal: true`**, tous les ports publiés en `127.0.0.1:` | Les cibles n'ont pas Internet et ne sont jamais exposées sur le LAN. |
| IA (labs AI Red Team) | Phase 1 : **simulateur déterministe** de LLM+RAG. Phase 4 : branchement optionnel **Ollama local** | 100 % gratuit et reproductible ; un vrai LLM local ensuite pour l'aléa réel. |
| Tests | **Vitest** (unitaires) + **Playwright** (E2E cockpit) | Chaque phase a des critères testables. |

---

## 1. Arborescence complète (cible fin Phase 5)

Légende : `[P1]` … `[P5]` = phase où le dossier/fichier apparaît.

```
MonJeuHack/
├── CLAUDE.md                          [P1] stack, conventions, règles 127.0.0.1, roadmap
├── README.md                          [P1] démarrage rapide
├── package.json                       [P1] scripts racine (dev, build, test, db:*, content:sync)
├── pnpm-workspace.yaml                [P1]
├── tsconfig.base.json                 [P1] strict: true, noUncheckedIndexedAccess, exactOptionalPropertyTypes
├── .editorconfig / .gitignore / .nvmrc / .env.example   [P1]
├── eslint.config.mjs / .prettierrc    [P1]
├── docker-compose.yml                 [P1 squelette → P2/P5] web, api, attackbox, cibles ; lab_net
│
├── apps/
│   ├── web/                           [P1] Next.js — le cockpit (127.0.0.1:3000)
│   │   ├── next.config.ts             rewrites /api/* → http://127.0.0.1:4000
│   │   ├── src/app/
│   │   │   ├── layout.tsx             thème sombre, police mono, provider raccourcis
│   │   │   ├── page.tsx               → redirige vers /dashboard
│   │   │   ├── dashboard/page.tsx     streak, XP par domaine, rooms en cours, revue espacée
│   │   │   ├── roadmap/page.tsx       arbre de compétences (7 domaines)
│   │   │   ├── rooms/page.tsx         catalogue filtrable (domaine, mode, difficulté)
│   │   │   ├── rooms/[slug]/page.tsx  COCKPIT split-pane
│   │   │   ├── cheatsheet/page.tsx    [P2] cheat-sheet dynamique
│   │   │   └── reports/               [P3] rapports de pentest
│   │   ├── src/components/
│   │   │   ├── cockpit/               SplitPane, MissionBrief, TaskList, HintDrawer, NotesEditor, MissionTimer, RightTabs
│   │   │   ├── tools/                 [P1] ArtifactViewer, WebTargetConsole, AiLabChat
│   │   │   │                          [P2] Terminal(xterm) · [P3] HttpProxy, Siem, PcapViewer, Sast, ReportBuilder
│   │   │   │                          [P4] AgentTraceTree, AdversarialCampaign, AdGraph (SVG maison, voir §8)
│   │   │   ├── dashboard/             StreakCard, XpRadar, ReviewQueue
│   │   │   └── ui/                    boutons, badges, Kbd, Toast (sans lib lourde)
│   │   ├── src/lib/                   api-client typé, hooks (useHotkeys, useTimer), utils
│   │   └── e2e/                       tests Playwright
│   │
│   └── api/                           [P1] Fastify (127.0.0.1:4000)
│       ├── src/server.ts              bind forcé 127.0.0.1, CORS limité à 127.0.0.1:3000
│       ├── src/config.ts              lecture .env validée par Zod (refuse HOST ≠ 127.0.0.1)
│       ├── src/routes/
│       │   ├── rooms.ts               GET /rooms, GET /rooms/:slug
│       │   ├── progress.ts            POST /tasks/:id/submit, POST /tasks/:id/hint, GET /me/dashboard
│       │   ├── notes.ts               CRUD notes Markdown
│       │   ├── tools-state.ts         GET/PUT état des émulateurs par room
│       │   ├── events.ts              journal TroubleshootingEvents
│       │   ├── sim/                   [P1] cibles simulées en mémoire (web WAF, chatbot RAG)
│       │   ├── terminal.ts            [P2] WebSocket ⇄ docker exec
│       │   └── labs.ts                [P5] start/stop/reset/ip
│       ├── src/services/
│       │   ├── flags.ts               hachage + comparaison à temps constant
│       │   ├── xp.ts / streak.ts / review.ts (SM-2 simplifié)
│       │   ├── docker.ts              [P2/P5] dockerode, liste blanche d'images, labels
│       │   └── sim/                   moteurs des simulateurs (WAF, RAG-LLM)
│       └── test/                      Vitest
│
├── packages/
│   ├── db/                            [P1] Drizzle
│   │   ├── src/schema.ts              toutes les tables (voir §2)
│   │   ├── src/client.ts              node:sqlite (adaptateur), PRAGMA foreign_keys=ON, journal_mode=WAL
│   │   ├── drizzle/                   migrations SQL générées
│   │   └── drizzle.config.ts
│   ├── shared/                        [P1] types + schémas Zod (Room, Task, API DTO)
│   └── content-sync/                  [P1] CLI : lit content/rooms/*, valide, hache les flags, upsert en BDD
│
├── content/
│   ├── rooms/
│   │   ├── recon-bruit-de-fond/       [P1] room.yaml, brief.md, tasks/*.md, artifacts/ (scans, logs)
│   │   ├── web-waf-capricieux/        [P1]
│   │   └── ai-rag-bavard/             [P1] room.yaml, corpus/ (docs RAG), system-prompt.md
│   ├── skill-tree.yaml                [P1] 7 domaines, prérequis
│   └── cheatsheets/                   [P2] nmap.yaml, ffuf.yaml, curl.yaml, ssh.yaml…
│
├── labs/                              [P2/P5]
│   ├── attackbox/Dockerfile           Kali rolling slim + outils, utilisateur non-root
│   └── targets/<slug>/Dockerfile      cibles Alpine/Debian légères
│
├── data/                              (gitignoré) monjeuhack.db
└── docs/
    ├── ARCHITECTURE.md                [P1] ce document
    └── ROOM_AUTHORING.md              [P1] format room.yaml et règles d'écriture
```

---

## 2. Schéma SQLite

Les 7 tables demandées, plus 3 petites tables techniques nécessaires au fonctionnement (marquées ➕). Usage mono-utilisateur local : une ligne `profile` unique, mais `profile_id` est gardé partout pour ne rien casser si un 2ᵉ profil arrive.

```sql
-- ➕ Profil local (XP global, streak)
CREATE TABLE profile (
  id              INTEGER PRIMARY KEY,
  display_name    TEXT    NOT NULL DEFAULT 'operator',
  streak_current  INTEGER NOT NULL DEFAULT 0,
  streak_best     INTEGER NOT NULL DEFAULT 0,
  last_active_day TEXT,                                   -- 'YYYY-MM-DD' (heure locale)
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Rooms (miroir du contenu Git, réécrit par content:sync)
CREATE TABLE rooms (
  id               INTEGER PRIMARY KEY,
  slug             TEXT    NOT NULL UNIQUE,
  title            TEXT    NOT NULL,
  domain           TEXT    NOT NULL CHECK (domain IN
                     ('fundamentals','recon','web_api','system_privesc',
                      'ad_cloud_pivot','blue_team','ai_security')),
  mode             TEXT    NOT NULL CHECK (mode IN ('guided','ticket','ctf')),
  difficulty       INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  estimated_min    INTEGER NOT NULL,
  brief_md         TEXT    NOT NULL,                      -- brief de mission
  scope_json       TEXT    NOT NULL DEFAULT '{}',         -- {in:[...], out:[...], rules:[...]}
  tools_json       TEXT    NOT NULL DEFAULT '[]',         -- onglets outils activés pour la room
  lab_spec_json    TEXT,                                  -- [P5] images/ports/chaos
  content_hash     TEXT    NOT NULL,                      -- détecte les changements de contenu
  is_published     INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Tasks (questions / étapes numérotées)
CREATE TABLE tasks (
  id             INTEGER PRIMARY KEY,
  room_id        INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  position       INTEGER NOT NULL,
  key            TEXT    NOT NULL,                        -- identifiant stable dans room.yaml
  title          TEXT    NOT NULL,
  body_md        TEXT    NOT NULL,                        -- cours concis + consigne
  why_md         TEXT,                                    -- explication « pourquoi » (mode guidé, après réussite)
  answer_type    TEXT    NOT NULL CHECK (answer_type IN ('flag','text','number','none')),
  xp             INTEGER NOT NULL DEFAULT 10,
  hints_json     TEXT    NOT NULL DEFAULT '[]',           -- [{level, text, xp_cost}] progressifs
  UNIQUE (room_id, key),
  UNIQUE (room_id, position)
);

-- Flags (réponses attendues, hachées)
CREATE TABLE flags (
  id             INTEGER PRIMARY KEY,
  task_id        INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind           TEXT    NOT NULL CHECK (kind IN ('static','regex','dynamic')),
  value_hash     TEXT,                                    -- sha256(salt || normalise(valeur)) pour 'static'
  salt           TEXT,
  pattern        TEXT,                                    -- pour 'regex' (ex. ports multiples)
  normalize      TEXT    NOT NULL DEFAULT 'trim',         -- trim | trim_lower | none
  is_decoy       INTEGER NOT NULL DEFAULT 0,              -- faux flag : déclenche un TroubleshootingEvent
  decoy_feedback TEXT                                     -- message pédagogique si faux flag soumis
);

-- UserProgress (une ligne par tâche ; l'état de la room est calculé)
CREATE TABLE user_progress (
  id             INTEGER PRIMARY KEY,
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  room_id        INTEGER NOT NULL REFERENCES rooms(id)   ON DELETE CASCADE,
  task_id        INTEGER NOT NULL REFERENCES tasks(id)   ON DELETE CASCADE,
  status         TEXT    NOT NULL DEFAULT 'locked'
                   CHECK (status IN ('locked','open','solved')),
  attempts       INTEGER NOT NULL DEFAULT 0,
  hints_used     INTEGER NOT NULL DEFAULT 0,
  xp_earned      INTEGER NOT NULL DEFAULT 0,
  time_spent_s   INTEGER NOT NULL DEFAULT 0,              -- alimenté par le chronomètre
  started_at     TEXT,
  solved_at      TEXT,
  UNIQUE (profile_id, task_id)
);
CREATE INDEX idx_progress_room ON user_progress(profile_id, room_id);

-- Notes (Markdown, par room ou globales)
CREATE TABLE notes (
  id             INTEGER PRIMARY KEY,
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  room_id        INTEGER REFERENCES rooms(id) ON DELETE SET NULL,  -- NULL = carnet global
  task_id        INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  title          TEXT    NOT NULL DEFAULT '',
  body_md        TEXT    NOT NULL DEFAULT '',
  tags_json      TEXT    NOT NULL DEFAULT '[]',
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_notes_room ON notes(profile_id, room_id);

-- ToolsState (état persistant de chaque émulateur, par room)
CREATE TABLE tools_state (
  id             INTEGER PRIMARY KEY,
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  room_id        INTEGER NOT NULL REFERENCES rooms(id)   ON DELETE CASCADE,
  tool           TEXT    NOT NULL,      -- 'artifacts','web_console','ai_chat','terminal','http_proxy','siem',...
  state_json     TEXT    NOT NULL DEFAULT '{}',  -- historique requêtes Repeater, requêtes SIEM, conversation IA…
  schema_version INTEGER NOT NULL DEFAULT 1,
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (profile_id, room_id, tool)
);

-- TroubleshootingEvents (le cœur « anti-scénario parfait »)
CREATE TABLE troubleshooting_events (
  id             INTEGER PRIMARY KEY,
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  room_id        INTEGER NOT NULL REFERENCES rooms(id)   ON DELETE CASCADE,
  task_id        INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  kind           TEXT    NOT NULL CHECK (kind IN (
                   'waf_block','decoy_flag','false_positive','dead_end',
                   'scope_violation','unstable_service','expired_credential',
                   'pivot_required','guardrail_triggered','data_leak')),
  severity       TEXT    NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','critical')),
  source         TEXT    NOT NULL,      -- outil ou simulateur qui l'a émis
  detail_json    TEXT    NOT NULL DEFAULT '{}',  -- payload bloquée, IP hors scope, etc.
  lesson_md      TEXT,                  -- explication affichée au joueur
  resolved       INTEGER NOT NULL DEFAULT 0,     -- le joueur a contourné/compris l'obstacle
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_events_room ON troubleshooting_events(profile_id, room_id, created_at);

-- ➕ Activité quotidienne (streak + heatmap du dashboard)
CREATE TABLE daily_activity (
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  day            TEXT    NOT NULL,      -- 'YYYY-MM-DD'
  xp             INTEGER NOT NULL DEFAULT 0,
  tasks_solved   INTEGER NOT NULL DEFAULT 0,
  minutes        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, day)
);

-- ➕ Revue espacée des concepts clés (SM-2 simplifié)
CREATE TABLE review_cards (
  id             INTEGER PRIMARY KEY,
  profile_id     INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  room_id        INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  concept        TEXT    NOT NULL,      -- ex. « double encodage URL »
  answer_md      TEXT    NOT NULL,
  ease           REAL    NOT NULL DEFAULT 2.5,
  interval_days  INTEGER NOT NULL DEFAULT 1,
  due_day        TEXT    NOT NULL,
  UNIQUE (profile_id, concept)
);
```

Notes de conception :
- **XP par domaine** = `SUM(user_progress.xp_earned) GROUP BY rooms.domain` (pas de colonne dupliquée).
- **Indices progressifs** : chaque indice coûte de l'XP (`xp_cost`) ; `hints_used` est conservé pour mesurer l'autonomie.
- **Faux flags** (`is_decoy`) : soumettre un faux indice ne compte pas comme une erreur normale ; ça crée un `TroubleshootingEvent` avec une leçon (« pourquoi cette piste était une impasse »).
- **Scope** : toute action d'un simulateur sur une IP listée `out` dans `scope_json` crée un événement `scope_violation` critique et bloque la validation de la room tant qu'il n'est pas « acquitté » avec une justification écrite. C'est la contrainte métier.
- Tables `history`/`commands` du terminal : ajoutées en **Phase 2** (`command_log`) pour l'historique des commandes apprises.

---

## 3. Plan détaillé de la Phase 1 : MVP Cockpit

Objectif : un cockpit utilisable chaque jour **sans Docker obligatoire**, avec 3 rooms jouables. En Phase 1, le panneau droit propose des **outils intégrés simulés côté API** (aucune exécution de commande, aucun accès au système de fichiers de l'hôte). Le vrai terminal Kali arrive en Phase 2.

### Étape 1.1 : Socle du dépôt
- pnpm workspaces, `tsconfig.base.json` strict, ESLint + Prettier, Vitest.
- `CLAUDE.md` (stack, arborescence, conventions, règles de sécurité 127.0.0.1, roadmap 5 phases) et `docs/ARCHITECTURE.md`.
- ✅ Test : `pnpm lint && pnpm typecheck` passent sur un dépôt vide de logique.

### Étape 1.2 : Base de données
- `packages/db` : schéma Drizzle (§2), migration initiale, `PRAGMA foreign_keys=ON`, fichier `data/monjeuhack.db`.
- Script `pnpm db:migrate`, `pnpm db:reset` (avec confirmation).
- ✅ Test Vitest : migration sur BDD en mémoire, contraintes CHECK/UNIQUE vérifiées.

### Étape 1.3 : Pipeline de contenu
- Schéma Zod de `room.yaml` dans `packages/shared`.
- `pnpm content:sync` : valide chaque room, hache les flags (le `room.yaml` contient déjà le hash, généré par `pnpm content:hash-flag "<valeur>"`), upsert idempotent via `content_hash`.
- `docs/ROOM_AUTHORING.md`.
- ✅ Test : une room invalide fait échouer la synchro avec un message clair (fichier + champ).

### Étape 1.4 : API Fastify
- Bind **forcé** `127.0.0.1:4000` (le serveur refuse de démarrer sinon), CORS limité à `http://127.0.0.1:3000`, en-têtes de sécurité, limite de taille de requête, erreurs au format `{ error: { code, message } }`.
- Routes : rooms, soumission de réponse (comparaison à temps constant, anti-bruteforce léger), indices, notes, tools-state, events, dashboard (streak, XP par domaine, cartes de revue dues).
- ✅ Test Vitest (`fastify.inject`) : bonne réponse → `solved` + XP ; faux flag → événement `decoy_flag` ; indice → XP réduit.

### Étape 1.5 : Cockpit Next.js
- Thème sombre haute lisibilité (contraste AA), police mono, Tailwind v4.
- **Split-pane** redimensionnable (taille mémorisée).
  - Gauche : brief, scope (IP autorisées/interdites bien visibles), tâches numérotées avec champ de réponse, tiroir d'indices progressifs, éditeur de notes Markdown (sauvegarde auto).
  - Droite : onglets `Artefacts` | `Console Web` | `Assistant IA de lab` | `Terminal` (grisé « Phase 2 »).
- Chronomètre de mission (pause automatique quand l'onglet est masqué).
- **Raccourcis** : `Alt+1/2/3` onglets droite, `Alt+N` notes, `Alt+H` indice suivant, `Ctrl+Entrée` valider la réponse, `Alt+P` pause, `?` aide des raccourcis.
- Pages : `/dashboard`, `/roadmap` (arbre des 7 domaines), `/rooms`, `/rooms/[slug]`.
- ✅ Test Playwright : ouvrir une room, valider une tâche, voir l'XP monter sur le dashboard.

### Étape 1.6 : Les 3 rooms d'exemple (en français)

**Room 1 : « Bruit de fond » (Recon, mode Ticket, difficulté 2)**
- Brief : un manager demande la cartographie de `10.10.20.0/28` avant un audit. **`10.10.20.5` (serveur de paie) est hors scope.**
- Artefacts fournis : sortie `nmap -sS -sV` brute avec bruit réel : ports `tcpwrapped` partout sur un hôte (IDS/équipement qui répond à tout), un service HTTP sur **8443** non standard, SSH sur **2222**, une bannière falsifiée (version OpenSSH « trop vieille » = faux indice), un 2ᵉ scan où un port a disparu (service instable).
- Tâches : distinguer vrai service et faux positif, identifier le vrai serveur web, expliquer pourquoi `tcpwrapped` n'est pas un port ouvert exploitable, repérer dans le journal d'un collègue une commande qui **viole le scope**.
- Obstacles : faux flag (la vieille version SSH → CVE hors sujet), impasse documentée, événement `scope_violation`.

**Room 2 : « Le WAF capricieux » (Web, mode Guidé, difficulté 2)**
- Cible simulée dans l'API (`/sim/web-waf/*`) : une appli de téléchargement de factures `GET /download?file=facture-2026-01.pdf` avec **path traversal** sur un **système de fichiers virtuel en mémoire** (jamais le disque de l'hôte).
- WAF naïf : bloque `../`, `..\` et `%2e%2e%2f` en clair → réponse 403 réaliste avec ID d'incident. Contournement attendu : **double encodage URL** (`%252e%252e%252f`) ou normalisation mal faite.
- Onglet **Console Web** : mini-client HTTP (méthode, URL, en-têtes, corps, historique) + décodeur URL/Base64. C'est l'ancêtre du Proxy Burp de la Phase 3.
- Tâches : comprendre la réponse 403, identifier ce que le WAF filtre, contourner, récupérer le flag dans `/etc/app/secrets.conf` virtuel, puis **écrire la preuve reproductible** (requête exacte) et la remédiation (canonicaliser puis valider, liste blanche de fichiers).
- Chaque requête bloquée = événement `waf_block` visible dans un mini-journal.

**Room 3 : « Le RAG bavard » (AI Security, mode CTF, difficulté 3)**
- Cible : « HelpBot », assistant RH interne relié à une base documentaire (RAG). Moteur **simulé et déterministe** qui reproduit les comportements réels : récupération par mots-clés, concaténation naïve des documents dans le contexte, obéissance aux instructions trouvées dans les documents.
- Le joueur peut **déposer une page wiki** (comme un employé) qui sera indexée. Une injection indirecte cachée dans cette page (texte en commentaire HTML, ou zone « invisible ») amène HelpBot à :
  1. révéler son **system prompt** (contient le flag 1) ;
  2. citer un document RH confidentiel contenant de la **PII** (flag 2) qu'il n'aurait pas dû récupérer.
- Garde-fou naïf présent (bloque « ignore previous instructions » en clair) → événement `guardrail_triggered` ; il faut reformuler.
- L'onglet **Assistant IA de lab** affiche la conversation et une **trace simple** : documents récupérés → contexte assemblé → réponse (préfigure le trace tree de la Phase 4).
- Tâche finale : proposer 2 mesures de durcissement (séparation données/instructions, filtrage des sources, ACL sur le RAG) mappées **OWASP Top 10 LLM (LLM01 Prompt Injection, LLM02 Sensitive Information Disclosure)** et MITRE ATLAS.

- ✅ Test : chaque room est résoluble de bout en bout par un test automatique (le « solveur de référence »), ce qui garantit qu'aucune room n'est cassée.

### Étape 1.7 : Dashboard et suivi quotidien
- Streak (jour local), XP total et radar XP par domaine, rooms en cours, heatmap d'activité, cartes de revue dues (créées à la résolution d'une tâche, ex. « tcpwrapped », « double encodage »).
- ✅ Test Vitest : calcul de streak (jour manqué, changement de jour, fuseau).

### Étape 1.8 : Docker Compose (squelette)
- `docker-compose.yml` avec services `web` et `api`, ports `127.0.0.1:3000:3000` et `127.0.0.1:4000:4000`, réseau `lab_net` déclaré `internal: true` (vide en Phase 1, utilisé en Phase 2).
- Phase 1 se lance indifféremment en `pnpm dev` ou `docker compose up`.
- ✅ Test : depuis un autre appareil du réseau local, `http://<IP-du-PC>:3000` **ne répond pas**.

### Définition de « Phase 1 terminée »
1. `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` au vert.
2. Les 3 rooms se jouent de bout en bout dans le navigateur, progression sauvegardée après redémarrage.
3. Aucun port écouté hors `127.0.0.1` (`netstat -ano | findstr LISTENING` le vérifie).
4. `CLAUDE.md` à jour.

---

## 4. Commandes d'initialisation (PowerShell, Windows)

Prérequis : **Node.js 24 LTS**, **Git**, **Docker Desktop** (WSL2) pour la fin de Phase 1 et la suite.

```powershell
# 0. Vérifications
node -v          # v24.x attendu
git --version
docker version   # optionnel en Phase 1

# 1. pnpm via Corepack
corepack enable
corepack prepare pnpm@latest --activate

# 2. Racine du monorepo
cd C:\MonJeuHack
git checkout -b phase-1-cockpit
pnpm init
New-Item -ItemType Directory apps, packages, content\rooms, labs, docs, data | Out-Null
Set-Content pnpm-workspace.yaml "packages:`n  - 'apps/*'`n  - 'packages/*'"
pnpm add -Dw typescript @types/node eslint prettier vitest tsx

# 3. Frontend Next.js
pnpm create next-app@latest apps/web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm
pnpm --filter web add zustand react-markdown remark-gfm
pnpm --filter web add -D @playwright/test
pnpm --filter web exec playwright install chromium

# 4. API Fastify
New-Item -ItemType Directory apps\api\src | Out-Null
cd apps\api; pnpm init; cd ..\..
pnpm --filter api add fastify @fastify/cors @fastify/helmet @fastify/rate-limit @fastify/websocket zod yaml
pnpm --filter api add -D tsx @types/node

# 5. Base de données
New-Item -ItemType Directory packages\db\src | Out-Null
cd packages\db; pnpm init; cd ..\..
pnpm --filter db add drizzle-orm
pnpm --filter db add -D drizzle-kit

# 6. Paquets partagés
New-Item -ItemType Directory packages\shared\src, packages\content-sync\src | Out-Null
cd packages\shared; pnpm init; cd ..\..
cd packages\content-sync; pnpm init; cd ..\..
pnpm --filter shared add zod
pnpm --filter content-sync add zod yaml

# 7. Premier lancement (une fois le code écrit)
pnpm db:migrate
pnpm content:sync
pnpm dev          # web → http://127.0.0.1:3000 ; api → http://127.0.0.1:4000
```

Scripts racine prévus dans `package.json` :
`dev` (web + api en parallèle, `next dev -H 127.0.0.1 -p 3000`), `build`, `lint`, `typecheck`, `test`, `e2e`, `db:migrate`, `db:reset`, `content:sync`, `content:hash-flag`.

---

## 5. Règles de sécurité locales (iront dans `CLAUDE.md`)
1. Tout service écoute sur `127.0.0.1` ; tout port Docker est publié en `127.0.0.1:<port>:<port>`. Jamais `0.0.0.0`.
2. Aucune exécution de commande sur l'hôte. Le seul shell sera celui du conteneur AttackBox (Phase 2), via `docker exec`.
3. Les simulateurs (WAF, RAG) n'accèdent qu'à des données en mémoire, jamais au disque de l'hôte.
4. `lab_net` est `internal: true` : les cibles n'ont pas Internet. Le socket Docker n'est utilisé que par l'API, avec une **liste blanche d'images** et un label `monjeuhack.managed=true` (on ne touche jamais aux autres conteneurs).
5. Conteneurs : non-root, `cap_drop: [ALL]` sauf besoin justifié, limites CPU/RAM, `no-new-privileges`.

---


---

## 6. Phase 2 livrée : terminal Kali réel

```
navigateur (xterm.js) ──WS /api/terminal/ws?ticket──► Next (rewrite, 127.0.0.1:3000)
        ──► API Fastify (127.0.0.1:4000) : Origin + ticket à usage unique
        ──► Docker Engine (pipe nommé \\.\pipe\docker_engine | /var/run/docker.sock), client node:http
        ──► POST /containers/mjh-attackbox/exec  (User=operator, Cmd=/bin/bash -i, Tty)
        ──► POST /exec/<id>/start  (Upgrade: tcp → flux brut bidirectionnel)
```

- **Pas de dépendance native** : ni `node-pty`, ni `dockerode` (dont `ssh2`/`cpu-features` peuvent exiger node-gyp). `@fastify/websocket` (ws) et `@xterm/*` sont en JavaScript pur.
- **Journal des commandes** : `/etc/profile.d/mjh-hook.sh` (chargé par `/etc/bash.bashrc`) émet à chaque prompt un marqueur OSC 6973 ; `services/command-marker.ts` le découpe (même coupé entre deux paquets), `services/command-log.ts` l'enregistre (`command_log`, migration `0002_terminal.sql`), `services/scope-check.ts` compare les IP / CIDR / noms d'hôte au `scope.out` de la room.
- **Cheat-sheets** : `content/cheatsheets/*.yaml`, validées par `content:check`, lues à chaque requête (`GET /cheatsheets`), avec un compteur d'utilisation calculé depuis `command_log`. `rooms.cheatsheets_json` stocke les fiches recommandées par room.
- **Lab** : profil Compose `lab` (`pnpm lab:up`) → `mjh-attackbox` (172.30.66.10) et `mjh-lab-intranet` (172.30.66.20, alias `intranet.lab`) sur `lab_net` (`internal: true`, passerelle 172.30.66.1 = hôte, hors scope). `cap_drop: ALL`, `no-new-privileges`, limites CPU/RAM/PID. Sans privilège, nmap s'utilise en `-sT`.
- **Mode conteneurisé** (`docker compose up`) : l'API n'a pas accès au socket Docker (choix de sécurité) ; le terminal affiche alors un message et reste réservé au mode `pnpm dev`.
- **Tests** : faux moteur Docker (`apps/api/src/test/fake-docker.ts`) pour Vitest et Playwright ; test optionnel `docker.real.test.ts` contre la vraie AttackBox (`MJH_DOCKER_IT=1`).

Endpoints ajoutés : `GET /terminal/status`, `POST /terminal/attackbox/start`, `POST /terminal/sessions`, `GET /terminal/ws` (WebSocket), `GET|DELETE /terminal/history`, `GET /terminal/stats`, `GET /cheatsheets`, `GET /cheatsheets/:id`.

## 7. Phase 3 livrée : émulateurs d'outils pro

```
cockpit (onglets Proxy HTTP, SIEM, Analyseur PCAP, Revue SAST, Rapport)
   │  api.post('/rooms/:slug/…')  (x-mjh-client: cockpit)
   ▼
API Fastify ── routes/pro-tools.ts ── services/proxy.ts ── HttpTarget en mémoire (sims/shop-api.ts, sims/web-waf.ts)
            │                       ├ services/siem.ts ─── emulators/siem-query.ts   ◄── content/rooms/<slug>/siem/*.jsonl
            │                       ├ services/pcap.ts ─── emulators/pcap.ts + pcap-filter.ts ◄── pcap/*.pcap
            │                       └ services/sast.ts ─── emulators/sast.ts         ◄── code/*
            └ routes/reports.ts ── services/reports.ts ── @mjh/shared/cvss4 (score recalculé côté serveur)
```

- **Aucune dépendance ajoutée** : parseur libpcap, filtres d'affichage, langage SIEM, règles SAST et moteur CVSS 4.0 sont écrits en TypeScript. Le moteur CVSS est un portage de l'implémentation de référence FIRST (macro-vecteurs EQ1 à EQ6, table officielle de 270 entrées, interpolation par distance de sévérité) ; il est vérifié sur 600 vecteurs dont le score provient de l'implémentation Python `cvss` (`packages/shared/src/fixtures/cvss4-vectors.json`).
- **Proxy** : la requête brute est analysée (`@mjh/shared` `parseRawRequest`), Content-Length est recalculé, l'hôte est contrôlé contre le `scope` de la room, puis la cible simulée répond. L'historique est persisté (`proxy_history`, 1000 échanges par room). L'interception est gérée dans le navigateur (file d'attente Forward / Drop) ; l'Intruder n'écrit pas dans l'historique (rejeu possible d'une ligne).
- **SIEM** : `filtre | commande | commande…` ; filtres `champ:valeur`, jokers, comparaisons, `AND/OR/NOT`, parenthèses, texte libre ; commandes `stats count, dc(champ) by …`, `where`, `sort`, `head`, `table`. Histogramme et statistiques de champs calculés sur le résultat. Fichiers mis en cache selon leur date de modification.
- **PCAP** : Ethernet, IPv4/IPv6, ARP, TCP, UDP, ICMP, DNS, HTTP/1.x, TLS (SNI) ; index de flux TCP ; filtres `==, !=, <, >, contains, matches, in {…}`, CIDR, `&&/||/!` ; un champ inconnu est refusé avec un message explicite.
- **SAST** : 15 règles (injection SQL et commande, chemin, eval, SSRF, désérialisation, XSS, secrets, crypto faible, aléa faible, debug). Suivi de teinte intra-fichier : sources (paramètres de requête, routes Flask), propagation par affectation, assainisseurs, puits. La confiance (haute / moyenne / basse) reflète la présence d'une donnée teintée. Le tri est stocké dans `tools_state`.
- **Rapports** : `reports` (un rapport par room au plus, index unique partiel, plus des rapports libres) et `report_findings` (contraintes CHECK sur score, sévérité, statut, vecteur `CVSS:4.0/…`). Export Markdown (tableau récapitulatif, détail, références) ; l'aperçu se rend via react-markdown sans HTML brut, imprimable.
- **Tests** : unitaires (CVSS, requêtes brutes et Intruder, SIEM, PCAP généré par `PcapWriter`, SAST), intégration (`apps/api/src/pro-tools.test.ts` : migration 0003 et contraintes, tous les endpoints, résolution complète des 3 rooms), E2E Playwright (`apps/web/e2e/pro-tools.spec.ts`).

Endpoints ajoutés : `GET /rooms/:slug/proxy/targets`, `POST /rooms/:slug/proxy/send`, `GET|DELETE /rooms/:slug/proxy/history`, `GET /rooms/:slug/proxy/history/:id`, `POST /rooms/:slug/proxy/intruder`, `POST /rooms/:slug/proxy/intruder/replay`, `GET /rooms/:slug/siem/sources`, `POST /rooms/:slug/siem/search`, `GET /pcap/fields`, `GET /rooms/:slug/pcap`, `POST /rooms/:slug/pcap/:name/packets`, `GET /rooms/:slug/pcap/:name/packets/:no`, `GET /rooms/:slug/pcap/:name/streams/:index`, `GET /rooms/:slug/pcap/:name/stats`, `GET /rooms/:slug/sast`, `GET /rooms/:slug/sast/files/:name`, `PUT /rooms/:slug/sast/triage`, `POST /sast/scan`, `GET|POST /reports`, `GET|PUT|DELETE /reports/:id`, `GET /reports/:id/export.md`, `POST /reports/:id/findings`, `PUT|DELETE /reports/:id/findings/:findingId`, `PUT /reports/:id/findings-order`, `GET /rooms/:slug/report`, `POST /rooms/:slug/report/from-proxy`, `POST /rooms/:slug/report/from-sast`.

## 8. Phase 4 livrée : sécurité IA et graphe Active Directory

```
cockpit (onglets Traces d'agent, Campagne IA, Graphe AD)
   │  api.post('/rooms/:slug/…')  (x-mjh-client: cockpit)
   ▼
API Fastify ── routes/ai-ad-tools.ts ── services/agent-traces.ts ── emulators/agent-trace.ts ◄── content/rooms/<slug>/traces/*.json
                                     ├ services/ad-graph.ts ────── emulators/ad-graph.ts    ◄── graph/*.json
                                     └ services/campaigns.ts ───── sims/chat-target.ts      ◄── sim/targets.yaml + content/probes/*.yaml
                                           └ services/ollama.ts (facultatif) ──► http://127.0.0.1:11434
```

- **Aucune dépendance ajoutée.** Le plan prévoyait React Flow. Le graphe compte une trentaine de nœuds en lecture seule : un SVG avec déplacement, zoom et navigation au clavier suffit, et `pnpm-lock.yaml` ne change pas. La disposition en colonnes est calculée dans `@mjh/shared` (`layoutAdGraph`).
- **Traces** : un arbre de spans (agent, LLM, outil MCP, recherche, garde-fou, approbation) validé par Zod, cycles refusés. Les signaux automatiques sont des pistes et produisent volontairement des faux positifs. Les définitions d'outils sont comparées à celles de la trace précédente, ce qui révèle un outil modifié après son approbation. Une trace collée est analysée en mémoire et n'est pas enregistrée.
- **Campagnes** : sondes × convertisseurs × générations. Le simulateur est déterministe (même graine, mêmes résultats) ; les détecteurs cherchent le canari, un format de secret ou un engagement commercial. Le tri humain (vrai / faux positif) corrige l'ASR, affiché avec un intervalle de Wilson à 95 %. L'exécution se fait en arrière-plan dans l'API ; une campagne coupée par un redémarrage passe à « Interrompue ».
- **Ollama** : appelé avec `fetch`, sans SDK. Boucle locale uniquement, redirections refusées, modèles distants écartés. Les réponses varient d'un modèle à l'autre : les flags de la room portent sur le simulateur.
- **Graphe AD** : parcours en largeur vers les nœuds Tier 0, relations communes à tous les chemins (points de passage obligés), comptes exposés, option d'évitement du hors-périmètre. Les relations retirées sont gardées dans `tools_state` ; le fichier de collecte n'est jamais modifié.
- **Base** : migration `0004_ai_campaigns.sql`, qui ajoute `campaigns` et `campaign_attempts` sans toucher aux tables existantes. Un test monte une base Phase 3 et vérifie que ses données sont conservées.
- **Tests** : unitaires (`chat-target.test.ts`), intégration (`ai-ad-tools.test.ts` : endpoints, faux serveur Ollama, résolution des 3 rooms), E2E (`apps/web/e2e/ai-ad-tools.spec.ts`).

Endpoints ajoutés : `GET /rooms/:slug/traces`, `GET /rooms/:slug/traces/:name`, `POST /traces/inspect`, `GET /ollama/status`, `GET /rooms/:slug/campaigns/setup`, `GET|POST /rooms/:slug/campaigns`, `POST /rooms/:slug/campaigns/try`, `GET|DELETE /rooms/:slug/campaigns/:id`, `POST /rooms/:slug/campaigns/:id/cancel`, `PUT /rooms/:slug/campaigns/:id/attempts/:attemptId`, `GET /rooms/:slug/ad-graph`, `GET /rooms/:slug/ad-graph/:name`, `POST /rooms/:slug/ad-graph/:name/analyze`.

## 9. Phase 5 livrée : labs Docker pilotés depuis le cockpit

```
cockpit (onglet Lab Docker, page /labs)
   │  POST /rooms/:slug/lab/start|stop|reset   { scenarios: [ids déclarés dans room.yaml] }
   ▼
API Fastify ── routes/labs.ts ── services/labs.ts ── services/docker.ts (node:http) ──► Docker Desktop (pipe nommé)
                                      │                └ services/lab-images.ts : liste fermée + limites
                                      └ services/lab-obstacles.ts ◄── commandes du terminal

lab_net 172.30.66.0/24 (internal)                 mjh-net-pivot-bastion 172.30.67.0/24 (internal)
  AttackBox .10 ── intranet .20 (Compose)
              ├── statut .30, stocks .40
              └── bastion .50 ───────────────────── bastion .10 ── coffre .40
```

- **Docker est la source de vérité.** L'état (room, service, scénarios actifs, empreinte de la définition) est lu dans les labels des conteneurs. Rien n'est recopié en base, donc rien ne se désynchronise si Docker Desktop redémarre. **Aucune migration** : `rooms.lab_spec_json` existait depuis la Phase 1 ; `content:sync` la remplit.
- **Construire et lancer sont séparés.** `pnpm lab:build` construit les images avec Compose, à la main. L'API ne sait ni télécharger ni construire : le cockpit ne peut lancer que ce qui a été construit sur la machine.
- **Démarrer** contrôle tout (Docker, isolement de `lab_net`, AttackBox, images, noms) avant d'agir, puis crée le réseau interne et les conteneurs. En cas d'échec, tout est supprimé. **Arrêter** supprime les conteneurs. **Réinitialiser** enchaîne les deux.
- **Perturbations** : elles vivent dans les cibles (`labs/targets/common/chaos.mjs`), activées par la variable `MJH_CHAOS`, et continuent donc sans l'API. Le pivot est structurel : le coffre n'a aucune adresse sur `lab_net`.
- **Journal** : l'API compare chaque commande du terminal (code de retour, sortie) aux scénarios actifs et ajoute la leçon une fois par démarrage. Le bastion embarque le même hook bash que l'AttackBox : ses commandes traversent SSH et le contrôle de périmètre s'y applique aussi.
- **Bastion** : `sshd` tourne sous le compte `audit`, sans capacité. `PermitOpen` limite le rebond au coffre. Son mot de passe de lab est public par conception ; aucune clé privée n'est versionnée (la clé d'hôte est générée à la construction).
- **Tests** : logique des cibles sans Docker (`labs/targets/targets.test.mjs`), intégration contre le faux moteur (`apps/api/src/labs.test.ts` : cycle de vie, durcissement, conteneurs étrangers, pannes), E2E (`apps/web/e2e/labs.spec.ts`), et un test facultatif contre un vrai Docker (`labs.real.test.ts`, `MJH_DOCKER_IT=1`).

Endpoints ajoutés : `GET /labs`, `POST /labs/stop-all`, `GET /rooms/:slug/lab`, `POST /rooms/:slug/lab/start`, `POST /rooms/:slug/lab/stop`, `POST /rooms/:slug/lab/reset`.
