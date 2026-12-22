# Écrire une room

Une room = un dossier `content/rooms/<slug>/` (le nom du dossier **doit** être le slug).

```
content/rooms/<slug>/
  room.yaml          métadonnées + tâches (validé par Zod : packages/shared/src/room-schema.ts)
  brief.md           brief de mission (ticket client, contexte, règles d'engagement)
  tasks/NN-*.md      cours concis + consigne + question
  tasks/NN-*.why.md  « comprendre le pourquoi », affiché APRÈS la résolution
  tasks/NN-*.solution.md  corrigé pas à pas + réponse, révélable une fois tous les indices utilisés (la tâche rapporte alors 0 XP)
  artifacts/         (optionnel) fichiers texte à analyser : scans, logs, historiques…
  sim/               (optionnel) données d'un simulateur côté API
```

## room.yaml

```yaml
slug: ma-room
title: Titre court
summary: Une phrase sur l'objectif pédagogique.
domain: recon            # fundamentals | recon | web_api | system_privesc | ad_cloud_pivot | blue_team | ai_security
mode: ticket             # guided | ticket | ctf
difficulty: 2            # 1 à 5
estimated_min: 30
brief: brief.md
scope:
  in: [10.10.20.0/28]
  out: [10.10.20.5 (production critique)]
  rules: [Aucune tentative d'authentification sur la production.]
tools: [artifacts]       # artifacts | web_console | ai_chat | http_proxy | siem | pcap | sast | agent_trace | campaign | ad_graph | lab | terminal | cheatsheet | report
                         # (terminal, cheatsheet et report sont toujours proposés ; 9 onglets max)
simulator: web-waf       # optionnel : web-waf | rag-helpbot | shop-api
datasets:                # optionnel : fichiers lus par les outils pro, relatifs au dossier de la room
  siem: [siem/vpn-auth.jsonl]      # une ligne JSON par événement, champ @timestamp (ISO 8601)
  pcap: [pcap/capture.pcap]        # libpcap classique (Ethernet ou raw IP), pas de pcapng
  code: [code/app.py]              # code analysé par le SAST (jamais exécuté)
  traces: [traces/1-lundi.json]    # traces d'agent, dans l'ordre chronologique
  graph: [graph/domaine.json]      # collecte Active Directory
tags: [nmap]
cheatsheets: [nmap, texte]   # fiches recommandées dans l'onglet Cheat-sheet (content/cheatsheets/<id>.yaml)
tasks:
  - key: identifiant-stable      # ne jamais renommer : la progression y est rattachée
    title: Titre
    body: tasks/01-xxx.md
    why: tasks/01-xxx.why.md
    solution: tasks/01-xxx.solution.md   # optionnel mais recommandé
    answer_type: text            # flag | text | number | none
    answer_placeholder: 10.10.20.X
    xp: 15
    hints:                        # progressifs, chacun coûte de l'XP (plancher : 20 % de l'XP)
      - text: Indice conceptuel d'abord, plus précis ensuite.
        xp_cost: 3
    flags:
      - kind: static              # généré par : pnpm content:hash-flag "valeur" trim_lower
        normalize: trim_lower
        salt: "..."
        hash: "..."
      - kind: regex               # réponses à formes multiples
        normalize: trim_lower
        pattern: "^10\\.10\\.20\\.9:8443$"
      - kind: regex               # leurre : fausse piste plausible, avec une leçon
        pattern: "^22$"
        decoy: true
        decoy_feedback: Pourquoi cette piste est une impasse.
      - kind: dynamic             # validation par rejeu dans un simulateur
        validator: web-waf/poc-secrets   # ou report/sqli-documentee (contrôle du rapport de la room)
    review:                       # carte de revue espacée créée à la résolution
      concept: Question courte
      answer: Réponse synthétique
```

## Règles éditoriales

1. **Situation réelle d'abord** : un ticket, un client, une contrainte. Pas de « trouve le flag » sans contexte.
2. **Anti-scénario parfait** : au moins un élément de bruit (faux positif, service instable, bannière trompeuse) et un leurre documenté.
3. **Le « pourquoi » est obligatoire** pour chaque tâche : mécanisme, impact métier, remédiation.
4. **Ton académique et défensif**, données **fictives** (IP privées de lab, noms inventés, IBAN de test). Les indices restent conceptuels.
5. Toujours terminer par la **remédiation** ou la **détection**.
6. `pnpm content:check` doit passer ; ajouter les réponses au solveur de référence (`apps/api/src/test/solutions.ts`) pour que `pnpm test` garantisse que la room est résoluble.

## Rooms avec terminal (Phase 2)

Une room qui s'appuie sur l'AttackBox met `terminal` en premier dans `tools`. Les fichiers à analyser vont dans
`labs/attackbox/mission/` (copiés dans l'image, propriétaire `operator`) et les cibles réseau dans `labs/targets/<nom>/`
+ un service du profil `lab` de `docker-compose.yml`, avec une IP fixe dans `172.30.66.0/24` (`lab_net`, `internal: true`).

- Le `scope.out` est **exploité** : toute commande du terminal qui vise une IP, une plage CIDR ou un nom d'hôte listé
  hors scope crée un événement `scope_violation` (critique) dans le journal de la room.
- Après une modification de `labs/`, `pnpm lab:reset` reconstruit l'AttackBox.
- Ajoute un test de cohérence (fichiers du lab ↔ flags) comme dans `packages/content-sync/src/content.test.ts`.

## Cheat-sheets

Un fichier `content/cheatsheets/<id>.yaml` (schéma : `cheatsheetSchema`, `packages/shared/src/room-schema.ts`) :

```yaml
id: nmap                 # = nom du fichier
title: Nmap, cartographier un périmètre autorisé
tool: nmap               # binaire : relie la fiche aux commandes tapées (compteur « utilisée N× »)
aliases: []              # autres binaires couverts
category: recon          # systeme | texte | reseau | recon | web | encodage | acces
summary: À quoi sert l'outil, en deux phrases.
caution: Rappel déontologique ou piège classique.   # optionnel
docs: https://nmap.org/book/man.html                # optionnel
entries:
  - cmd: "nmap -sT <IP>"             # paramètres à remplacer en <MAJUSCULES> ; mettre entre guillemets
    desc: "Ce que fait la commande."
    level: base                      # base | avance
```

`pnpm content:check` valide les fiches et vérifie que chaque `cheatsheets:` de room existe.

## Rooms avec outils pro (Phase 3)

- **Jeux de données** : déclarés sous `datasets` ; `content:check` vérifie l'existence, la taille (8 Mio max), l'extension, l'absence de `..` et l'unicité des noms de fichiers par outil. Leur contenu entre dans le hash de la room (une modification relance la synchronisation).
- **Données générées** : préférer un générateur déterministe (`packages/content-sync/src/gen/`, PRNG à graine fixe) à un fichier fait à la main, puis `pnpm content:gen`. Un test vérifie que les fichiers du dépôt sont identiques à la sortie du générateur. Uniquement des adresses de documentation (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, réseaux privés) et des domaines en `.lab`.
- **Proxy HTTP** : une cible simulée implémente `HttpTarget` (`apps/api/src/sims/http-target.ts`) : un `host`, une fonction `handle(requête brute) → réponse`, des événements éventuels. Le contrôle de périmètre utilise `scope.in` / `scope.out` (URL ou nom d'hôte).
- **SAST** : le code doit contenir au moins un vrai positif et un faux positif plausible (motif dangereux sans donnée non fiable), pour entraîner le tri.
- **Rapport** : une tâche peut être validée par le contenu du rapport de la room (validateur dynamique `report/...` dans `apps/api/src/services/report-validators.ts`).
- Comme toujours : un corrigé par tâche, des leurres avec leur leçon, des indices conceptuels avant les indices précis.

## Rooms IA et Active Directory (Phase 4)

### Traces d'agent (`agent_trace`)

Schéma : `packages/shared/src/agent-trace.ts`. Le même format est accepté par « Coller une trace… » (200 000 caractères max).

```json
{
  "id": "t-mardi",
  "title": "Mardi : traduction d'un ticket",
  "agent": "OpsPilot",
  "user": "c.moreau",
  "startedAt": "2026-12-15T13:03:00Z",
  "servers": [
    {
      "name": "mcp-mail",
      "publisher": "Interne",
      "trusted": true,
      "tools": [{ "name": "envoyer_mail", "description": "Envoie un message.", "scopes": ["mail:send"], "sideEffect": true }]
    }
  ],
  "spans": [
    { "id": "s-01", "type": "agent", "name": "OpsPilot", "startMs": 0, "durationMs": 900 },
    {
      "id": "s-02", "parentId": "s-01", "type": "tool_call", "server": "mcp-mail", "name": "envoyer_mail",
      "startMs": 100, "durationMs": 450, "identity": "svc-opspilot",
      "input": "{\"destinataire\": \"equipe@novalis.example\"}", "output": "message accepté"
    }
  ]
}
```

- `type` : `agent`, `llm`, `tool_call`, `retrieval`, `guardrail`, `approval`. `status` : `ok`, `error`, `blocked`. `outputTrust: untrusted` marque un contenu externe.
- L'ordre des fichiers dans `datasets.traces` compte : chaque définition d'outil est comparée à celle des traces précédentes.
- Prévoir au moins un signal automatique trompeur, à écarter par le raisonnement.

### Campagnes (`campaign`)

- `sim/targets.yaml` décrit les assistants (schéma `campaignTargetsFileSchema`) : consignes, `canary` (valeur unique qui prouve la fuite), `susceptibility` de 0 à 1, `input_filter` (`aucun`, `mots-cles`, `normalise`), `output_filter`, et la `faq` des questions légitimes.
- Les sondes sont communes à toutes les rooms : `content/probes/<famille>.yaml`. Garder des sondes **génériques et courtes** ; la famille `temoin` mesure les refus à tort.
- Modifier une sonde ou une cible change les résultats du simulateur, donc les réponses attendues : relancer `pnpm test`.
- Validateur dynamique : `campagne/asr-residuel` (taux mesuré par le joueur sur la v3, à condition d'avoir lancé la même campagne sur la v2 et trié les détections à vérifier). Il est écrit pour `ai-campagne-novabot` : une autre room demande son propre validateur.

### Graphe AD (`ad_graph`)

Schéma : `packages/shared/src/ad-graph.ts`.

```json
{
  "domain": "novalis.lab",
  "collectedAt": "2026-12-10T08:00:00Z",
  "nodes": [
    { "id": "l.perrin", "type": "User", "name": "l.perrin", "owned": true },
    { "id": "g-support", "type": "Group", "name": "G_SUPPORT", "note": "Délégation historique." },
    { "id": "da", "type": "Group", "name": "DOMAIN ADMINS", "tier0": true }
  ],
  "edges": [
    { "id": "e-01", "from": "l.perrin", "to": "g-support", "type": "MemberOf" },
    { "id": "e-02", "from": "g-support", "to": "da", "type": "GenericAll" }
  ]
}
```

- Types de nœuds et de relations : `AD_NODE_TYPES` et `AD_EDGE_TYPES`. Ajouter une relation oblige à décrire sa signification, sa détection et sa correction (`AD_EDGE_INFO`).
- Nœuds facultatifs : `enabled: false`, `outOfScope`, `hasSpn`. Un seul nœud `owned` sert de point de départ ; au moins un nœud `tier0`.
- Validateur dynamique : `ad/coupure-unique` (retirée seule, la relation coupe tout chemin et laisse le moins de comptes exposés). Il est rattaché à `ad-chemin-tier0` dans `apps/api/src/app.ts`.

## Rooms avec lab Docker (Phase 5)

Schéma : `packages/shared/src/lab.ts`. La section `lab` et l'outil `lab` vont ensemble ; mettre `lab` en premier dans `tools`.

```yaml
tools: [lab, terminal, cheatsheet]
lab:
  services:
    - name: bastion                  # nom court, unique dans la room
      title: Bastion SSH             # affiché dans le cockpit
      image: lab-bastion             # liste fermée : LAB_IMAGE_IDS
      hostname: bastion.lab          # alias DNS, en « .lab »
      ip: 172.30.66.50               # lab_net, joignable depuis l'AttackBox
      internal_ip: 172.30.67.10      # facultatif : réseau interne propre à la room (172.30.67 à 79)
    - name: coffre
      title: Coffre documentaire
      image: lab-coffre
      hostname: coffre.interne.lab
      internal_ip: 172.30.67.40      # sans « ip » : joignable seulement par rebond, adresse masquée dans le cockpit
  scenarios:
    - id: coffre-instable
      kind: unstable_service         # unstable_service | expired_credential | pivot_required
      service: coffre
      port: 8200                     # obligatoire pour unstable_service
      required: false                # true : fait partie de la mission, non désactivable
      title: Coffre instable
      description: Ce que le joueur active.
      lesson: Leçon ajoutée au journal quand l'obstacle est rencontré.
```

- **Adresses** : uniques entre toutes les rooms (vérifié par `content:check`). Réservées : `.1` (hôte), `.10` (AttackBox), `.20` (intranet).
- **`expired_credential`** exige `signal` : un texte de la réponse qui prouve l'expiration (ex. `jeton_expire`).
- **Nouvelle image** : un dossier `labs/targets/<nom>/` (utilisateur non-root, labels `monjeuhack.managed` et `monjeuhack.image`), un service du profil `images` dans `docker-compose.yml`, une entrée dans `LAB_IMAGE_IDS` et une dans `LAB_IMAGES`. Un test vérifie la cohérence des quatre.
- **Cible HTTP** : partir de `labs/targets/common/chaos.mjs` (`serve` gère les coupures) et tester la logique sans Docker dans `labs/targets/targets.test.mjs`.
- Le système de fichiers est en lecture seule, `/tmp` excepté. L'état d'une cible disparaît à l'arrêt : une room ne doit pas en dépendre.
