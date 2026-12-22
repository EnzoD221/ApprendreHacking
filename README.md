# MonJeuHack

MonJeuHack est un cockpit local pour apprendre la cybersécurité. Les rooms reprennent des situations d'entreprise, avec du bruit, des fausses pistes et un scope à respecter. Les outils sont intégrés et ta progression est suivie jour après jour. Tout tourne sur ta machine, sur `127.0.0.1`.

## Démarrage rapide (Windows / PowerShell)

Prérequis : **Node.js 24 LTS** (ou ≥ 22.16), **Git**. Aucun outil de compilation C++ n'est nécessaire. **Docker Desktop** (moteur WSL 2) ne sert qu'au terminal Kali (Phase 2) et aux labs (Phase 5) : le reste du cockpit fonctionne sans.

```powershell
corepack enable
pnpm install
pnpm bootstrap      # crée/migre data/monjeuhack.db et charge les 13 rooms
pnpm lab:up         # (Phase 2) construit et démarre l'AttackBox Kali + la cible intranet.lab
pnpm lab:build      # (Phase 5) construit les cibles des labs pilotés depuis le cockpit
pnpm dev            # cockpit : http://127.0.0.1:3000
```

Pour essayer le terminal Kali, ouvre la room **Premier contact** (`/rooms/terminal-premier-contact`), onglet **Terminal Kali**. Pour gérer le lab : `pnpm lab:status` (état), `pnpm lab:down` (arrêt) et `pnpm lab:reset` (reconstruit les conteneurs et remet l'AttackBox à zéro).

Vérifications :

```powershell
pnpm check        # lint + typecheck + tests unitaires/intégration (Docker non requis)
pnpm e2e          # tests navigateur (après « pnpm exec playwright install chromium » dans apps/web)
$env:MJH_DOCKER_IT=1; pnpm vitest run apps/api/src/docker.real.test.ts apps/api/src/labs.real.test.ts; Remove-Item Env:MJH_DOCKER_IT   # tests contre le vrai Docker (après lab:up et lab:build)
```

Outils pro (Phase 3, sans Docker) : **Proxy HTTP** dans *La boutique trop confiante* (`/rooms/web-api-shoplite`), **SIEM** et **Analyseur PCAP** dans *Nuit agitée au SOC* (`/rooms/soc-nuit-agitee`), **Revue SAST** dans *Revue de code avant mise en prod* (`/rooms/sast-revue-express`). Toutes les rooms ont un onglet **Rapport** (CVSS 4.0), et tu retrouves l'ensemble des rapports sur `/reports` (`Alt+G`).

IA et Active Directory (Phase 4, sans Docker) : **Traces d'agent** dans *L'agent trop zélé* (`/rooms/ai-agent-trop-zele`), **Campagne IA** dans *Campagne avant mise en service* (`/rooms/ai-campagne-novabot`), **Graphe AD** dans *Le chemin vers le Tier 0* (`/rooms/ad-chemin-tier0`).

Les campagnes utilisent un simulateur intégré, sans rien à installer. Pour les rejouer sur un vrai modèle local, installe [Ollama](https://ollama.com/download/windows) puis :

```powershell
ollama pull llama3.2:3b   # environ 2 Go
```

Le modèle apparaît alors dans la liste « Moteur » de l'onglet **Campagne IA** (recharge la page). `MJH_OLLAMA_URL=off` dans `.env` désactive la détection.

Labs Docker (Phase 5) : ouvre *Le service fantôme* (`/rooms/recon-service-fantome`), *Le jeton périmé* (`/rooms/api-jeton-perime`) ou *Derrière le bastion* (`/rooms/pivot-bastion`), puis **Démarrer le lab** dans l'onglet **Lab Docker**. La page `/labs` (`Alt+L`) montre les labs en cours et permet de tout arrêter d'un clic. Si le cockpit ne répond plus, passe par Docker :

```powershell
docker ps -a --filter label=monjeuhack.role=lab                                       # cibles des labs
docker ps -aq --filter label=monjeuhack.role=lab | ForEach-Object { docker rm -f $_ }   # tout supprimer
```

Mise à jour depuis une phase précédente : `pnpm bootstrap` applique les migrations manquantes et charge les nouvelles rooms. Ta progression est conservée.

Variante Docker : `docker compose up --build` puis http://127.0.0.1:3000.

Documentation : [CLAUDE.md](CLAUDE.md) (stack, conventions, sécurité, roadmap), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/ROOM_AUTHORING.md](docs/ROOM_AUTHORING.md).

> Spoilers : `content/rooms/*/sim/`, `labs/` et `apps/api/src/test/solutions.ts` contiennent les solutions.
