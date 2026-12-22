import { z } from 'zod';

/** Graphe d'attaque Active Directory (Phase 4), façon BloodHound : content/rooms/<slug>/graph/*.json. */

export const AD_NODE_TYPES = ['User', 'Group', 'Computer', 'OU', 'GPO', 'Domain'] as const;
export type AdNodeType = (typeof AD_NODE_TYPES)[number];

export const AD_EDGE_TYPES = [
  'MemberOf',
  'AdminTo',
  'HasSession',
  'ForceChangePassword',
  'AddMember',
  'GenericAll',
  'GenericWrite',
  'WriteDacl',
  'GPLink',
  'Contains',
  'CanRDP',
  'DCSync',
] as const;
export type AdEdgeType = (typeof AD_EDGE_TYPES)[number];

/** Lecture défensive de chaque relation : ce qu'elle signifie, comment la voir, comment la réduire. */
export const AD_EDGE_INFO: Record<
  AdEdgeType,
  { meaning: string; detection: string; remediation: string }
> = {
  MemberOf: {
    meaning: 'Appartenance à un groupe : les droits du groupe sont hérités, y compris par imbrication.',
    detection: 'Événements 4728, 4732 et 4756 (ajout à un groupe).',
    remediation: 'Limiter les groupes imbriqués et revoir les appartenances chaque trimestre.',
  },
  AdminTo: {
    meaning: 'Administrateur local de la machine : accès possible à ce que sa mémoire contient.',
    detection: 'Événement 4624 (type 3) suivi de 4672 sur la machine cible.',
    remediation: "Retirer les groupes larges des administrateurs locaux, déployer Windows LAPS.",
  },
  HasSession: {
    meaning: "Un compte a une session ouverte : ses secrets d'authentification sont sur la machine.",
    detection: "Connexions 4624 d'un compte Tier 0 hors des contrôleurs et postes d'administration.",
    remediation: "Interdire les connexions Tier 0 sur les machines de niveau inférieur (modèle d'administration en niveaux).",
  },
  ForceChangePassword: {
    meaning: "Droit de réinitialiser le mot de passe d'un compte sans connaître l'ancien.",
    detection: 'Événement 4724 (réinitialisation par un tiers).',
    remediation: "Retirer la délégation sur les comptes sensibles, la limiter à une OU d'utilisateurs standard.",
  },
  AddMember: {
    meaning: "Droit d'ajouter un membre au groupe, donc de s'en attribuer les droits.",
    detection: 'Événements 4728, 4732 et 4756.',
    remediation: 'Réserver la gestion du groupe à son propriétaire métier.',
  },
  GenericAll: {
    meaning: "Contrôle total de l'objet.",
    detection: 'Événement 5136 (modification d’un objet de l’annuaire).',
    remediation: 'Supprimer l’ACE et déléguer uniquement le droit nécessaire.',
  },
  GenericWrite: {
    meaning: "Écriture des attributs de l'objet.",
    detection: 'Événement 5136.',
    remediation: 'Supprimer l’ACE et déléguer attribut par attribut.',
  },
  WriteDacl: {
    meaning: "Modification des permissions de l'objet : équivaut à terme au contrôle total.",
    detection: 'Événement 5136 sur l’attribut nTSecurityDescriptor.',
    remediation: 'Supprimer l’ACE, surveiller toute modification de DACL sur les objets Tier 0.',
  },
  GPLink: {
    meaning: 'La stratégie de groupe s’applique au conteneur lié.',
    detection: 'Événement 5136 sur l’attribut gPLink.',
    remediation: 'Restreindre la modification des GPO liées à des objets sensibles.',
  },
  Contains: {
    meaning: "L'unité d'organisation contient l'objet.",
    detection: 'Événement 5139 (déplacement d’objet).',
    remediation: 'Isoler les objets Tier 0 dans une OU dédiée sans délégation.',
  },
  CanRDP: {
    meaning: 'Ouverture de session à distance autorisée, sans droit d’administration.',
    detection: 'Événement 4624 (type 10).',
    remediation: 'Réduire le groupe « Utilisateurs du Bureau à distance ».',
  },
  DCSync: {
    meaning: "Droit de réplication de l'annuaire : accès aux secrets de tous les comptes.",
    detection: 'Événement 4662 avec les droits de réplication, depuis une machine qui n’est pas un contrôleur.',
    remediation: 'Réserver la réplication aux contrôleurs de domaine.',
  },
};

const id = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,59}$/i, 'identifiant simple attendu');

export const adNodeSchema = z.object({
  id,
  type: z.enum(AD_NODE_TYPES),
  name: z.string().min(1).max(100),
  enabled: z.boolean().default(true),
  /** Actif critique (contrôleurs de domaine, administrateurs du domaine). */
  tier0: z.boolean().default(false),
  /** Compte supposé compromis (point de départ de l'exercice). */
  owned: z.boolean().default(false),
  /** Actif exclu de la mission : aucun chemin ne doit s'appuyer dessus. */
  outOfScope: z.boolean().default(false),
  /** Compte de service portant un SPN (ticket de service demandable par tout utilisateur). */
  hasSpn: z.boolean().default(false),
  note: z.string().max(500).default(''),
});
export type AdNode = z.infer<typeof adNodeSchema>;

export const adEdgeSchema = z.object({
  id,
  from: id,
  to: id,
  type: z.enum(AD_EDGE_TYPES),
  note: z.string().max(500).default(''),
});
export type AdEdge = z.infer<typeof adEdgeSchema>;

export const adGraphSchema = z
  .object({
    domain: z.string().min(1).max(100),
    collectedAt: z.iso.datetime(),
    nodes: z.array(adNodeSchema).min(1).max(2000),
    edges: z.array(adEdgeSchema).max(10_000),
  })
  .superRefine((g, ctx) => {
    const ids = new Set<string>();
    for (const [i, n] of g.nodes.entries()) {
      if (ids.has(n.id))
        ctx.addIssue({ code: 'custom', message: `nœud dupliqué « ${n.id} »`, path: ['nodes', i] });
      ids.add(n.id);
    }
    const edges = new Set<string>();
    for (const [i, e] of g.edges.entries()) {
      if (edges.has(e.id))
        ctx.addIssue({ code: 'custom', message: `relation dupliquée « ${e.id} »`, path: ['edges', i] });
      edges.add(e.id);
      for (const end of ['from', 'to'] as const) {
        if (!ids.has(e[end])) {
          ctx.addIssue({
            code: 'custom',
            message: `nœud inconnu « ${e[end]} »`,
            path: ['edges', i, end],
          });
        }
      }
    }
  });
export type AdGraph = z.infer<typeof adGraphSchema>;

export const adAnalyzeBody = z.object({
  /** Départs : identifiants de nœuds ; vide = comptes marqués « compromis ». */
  from: z.array(id).max(50).default([]),
  /** Cibles : identifiants de nœuds ; vide = actifs Tier 0. */
  to: z.array(id).max(50).default([]),
  /** Relations retirées pour simuler une remédiation. */
  removedEdges: z.array(id).max(500).default([]),
  avoidOutOfScope: z.boolean().default(false),
});
export type AdAnalyzeInput = z.infer<typeof adAnalyzeBody>;

export interface AdPathView {
  nodes: string[];
  edges: string[];
  /** Le chemin traverse au moins un actif hors périmètre. */
  outOfScope: boolean;
}

export interface AdAnalysisView {
  /** Plus courts chemins (10 au plus), tous de même longueur. */
  paths: AdPathView[];
  /** Relations présentes sur TOUS les chemins : en retirer une seule suffit à les couper. */
  chokePoints: string[];
  /** Utilisateurs actifs non Tier 0 ayant un chemin vers la cible. */
  exposedUsers: string[];
  totalUsers: number;
}

/* ---------- Disposition en couches (remplace une bibliothèque de graphes) ---------- */

export interface GraphPosition {
  x: number;
  y: number;
}

/**
 * Place les nœuds en colonnes selon leur distance (non orientée) aux cibles, celles-ci à droite,
 * puis ordonne chaque colonne par barycentre pour limiter les croisements. Déterministe.
 */
export function layoutAdGraph(
  graph: Pick<AdGraph, 'nodes' | 'edges'>,
  opts: { colGap?: number; rowGap?: number } = {},
): Record<string, GraphPosition> {
  const { colGap = 210, rowGap = 74 } = opts;
  const near = new Map<string, string[]>(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) {
    near.get(e.from)?.push(e.to);
    near.get(e.to)?.push(e.from);
  }
  const depth = new Map<string, number>();
  let frontier = graph.nodes.filter((n) => n.tier0).map((n) => n.id);
  if (frontier.length === 0 && graph.nodes[0]) frontier = [graph.nodes[0].id];
  for (let d = 0; frontier.length > 0; d++) {
    const next: string[] = [];
    for (const n of frontier) {
      if (depth.has(n)) continue;
      depth.set(n, d);
      next.push(...(near.get(n) ?? []));
    }
    frontier = next.filter((n) => !depth.has(n));
  }
  const maxDepth = Math.max(0, ...depth.values());
  // Nœuds isolés : colonne supplémentaire à gauche.
  for (const n of graph.nodes) if (!depth.has(n.id)) depth.set(n.id, maxDepth + 1);
  const last = Math.max(0, ...depth.values());

  const cols: string[][] = Array.from({ length: last + 1 }, () => []);
  for (const n of graph.nodes) cols[last - depth.get(n.id)!]!.push(n.id);
  const order = new Map<string, number>();
  const index = () => {
    for (const c of cols) c.forEach((n, i) => order.set(n, i - (c.length - 1) / 2));
  };
  index();
  for (let sweep = 0; sweep < 6; sweep++) {
    for (const c of cols) {
      const weight = new Map(
        c.map((n) => {
          const v = near.get(n) ?? [];
          const sum = v.reduce((a, m) => a + (order.get(m) ?? 0), 0);
          return [n, v.length ? sum / v.length : (order.get(n) ?? 0)];
        }),
      );
      c.sort((a, b) => weight.get(a)! - weight.get(b)! || a.localeCompare(b));
    }
    index();
  }
  const tallest = Math.max(1, ...cols.map((c) => c.length));
  const out: Record<string, GraphPosition> = {};
  cols.forEach((c, x) =>
    c.forEach((n) => {
      out[n] = { x: x * colGap, y: (order.get(n)! + (tallest - 1) / 2) * rowGap };
    }),
  );
  return out;
}
