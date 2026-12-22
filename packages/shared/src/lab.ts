import { z } from 'zod';
import type { AttackboxState, DockerState } from './api.ts';

/**
 * Labs dynamiques (Phase 5) : contrat entre room.yaml, l'API et le cockpit.
 * Une room ne choisit ni commande, ni variable d'environnement, ni volume, ni port publié :
 * seulement une image de la liste fermée ci-dessous et une adresse dans les réseaux du lab.
 */

export const LAB_IMAGE_IDS = ['lab-statut', 'lab-jetons', 'lab-coffre', 'lab-bastion'] as const;
export type LabImageId = (typeof LAB_IMAGE_IDS)[number];

export const CHAOS_KINDS = ['unstable_service', 'expired_credential', 'pivot_required'] as const;
export type ChaosKind = (typeof CHAOS_KINDS)[number];
export const CHAOS_LABELS: Record<ChaosKind, string> = {
  unstable_service: 'Service instable',
  expired_credential: 'Identifiant expiré',
  pivot_required: 'Pivot nécessaire',
};

const name = z.string().regex(/^[a-z][a-z0-9]{1,20}$/, 'nom court attendu (a-z, 0-9)');
const host = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\.lab$/, "nom d'hôte en « .lab » attendu");
const lastByte = '(?:[2-9]|[1-9]\\d|1\\d\\d|2[0-4]\\d|25[0-4])';
/** .1 = passerelle (hôte), .10 = AttackBox, .20 = intranet (Compose). */
const labIp = z
  .string()
  .regex(new RegExp(`^172\\.30\\.66\\.${lastByte}$`), 'adresse attendue dans 172.30.66.0/24')
  .refine((ip) => !['172.30.66.10', '172.30.66.20'].includes(ip), 'adresse réservée (AttackBox ou intranet)');
const internalIp = z.string().regex(new RegExp(`^172\\.30\\.(?:6[7-9]|7\\d)\\.${lastByte}$`), 'adresse attendue dans 172.30.67.0/24 à 172.30.79.0/24');

export const labServiceSchema = z
  .object({
    name,
    title: z.string().min(1).max(80),
    image: z.enum(LAB_IMAGE_IDS),
    hostname: host,
    /** Adresse sur lab_net, joignable depuis l'AttackBox. */
    ip: labIp.optional(),
    /** Adresse sur le réseau interne propre à la room (pivot). */
    internal_ip: internalIp.optional(),
  })
  .refine((s) => s.ip || s.internal_ip, 'ip ou internal_ip est obligatoire');
export type LabServiceSpec = z.infer<typeof labServiceSchema>;

export const labScenarioSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    kind: z.enum(CHAOS_KINDS),
    service: name,
    title: z.string().min(1).max(80),
    description: z.string().min(1).max(300),
    /** Leçon ajoutée au journal quand le joueur rencontre l'obstacle. */
    lesson: z.string().min(1),
    /** Fait partie de la mission : ne peut pas être désactivé. */
    required: z.boolean().default(false),
    /** Texte de la sortie du terminal qui révèle l'obstacle (identifiant expiré). */
    signal: z.string().min(4).max(80).optional(),
    /** Port concerné (service instable) : évite de confondre une panne avec un mauvais port. */
    port: z.number().int().min(1).max(65535).optional(),
  })
  .refine((s) => s.kind !== 'unstable_service' || s.port, { message: 'port obligatoire pour unstable_service', path: ['port'] })
  .refine((s) => s.kind !== 'expired_credential' || s.signal, { message: 'signal obligatoire pour expired_credential', path: ['signal'] });
export type LabScenarioSpec = z.infer<typeof labScenarioSchema>;

const duplicates = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i);

export const labSpecSchema = z
  .object({
    services: z.array(labServiceSchema).min(1).max(4),
    scenarios: z.array(labScenarioSchema).max(6).default([]),
  })
  .superRefine((lab, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    for (const d of duplicates(lab.services.map((s) => s.name))) issue(`service dupliqué « ${d} »`);
    for (const d of duplicates(lab.scenarios.map((s) => s.id))) issue(`scénario dupliqué « ${d} »`);
    for (const d of duplicates(lab.services.flatMap((s) => [s.ip, s.internal_ip]).filter((ip) => ip !== undefined))) issue(`adresse dupliquée ${d}`);
    const nets = new Set(lab.services.flatMap((s) => (s.internal_ip ? [internalSubnet(s.internal_ip)] : [])));
    if (nets.size > 1) issue('un seul réseau interne par room');
    for (const sc of lab.scenarios) {
      const target = lab.services.find((s) => s.name === sc.service);
      if (!target) issue(`scénario « ${sc.id} » : service inconnu « ${sc.service} »`);
      else if (sc.kind === 'pivot_required' && target.ip) issue(`scénario « ${sc.id} » : le service « ${sc.service} » est joignable directement`);
    }
  });
export type LabSpec = z.infer<typeof labSpecSchema>;

/** Sous-réseau /24 d'une adresse interne. */
export const internalSubnet = (ip: string): string => `${ip.split('.').slice(0, 3).join('.')}.0/24`;

/* ---------- Contrats de l'API ---------- */

export const labStartBody = z.object({
  /** Scénarios facultatifs à activer (les obligatoires le sont toujours). */
  scenarios: z.array(z.string().max(60)).max(6).default([]),
});

export type LabServiceState = 'running' | 'stopped' | 'missing';
export interface LabServiceView {
  name: string;
  title: string;
  hostname: string;
  state: LabServiceState;
  /** Adresse sur lab_net ; null si le service n'est joignable que par rebond. */
  ip: string | null;
}

export interface LabScenarioView {
  id: string;
  kind: ChaosKind;
  title: string;
  description: string;
  required: boolean;
  active: boolean;
}

export type LabState = 'running' | 'partial' | 'stopped';
/** Commande ou action à faire hors du cockpit pour débloquer le lab. */
export type LabBlocker = 'docker' | 'lab_up' | 'network';

export interface LabView {
  roomSlug: string;
  roomTitle: string;
  docker: DockerState;
  attackbox: AttackboxState;
  state: LabState;
  /** Ce qui empêche de démarrer le lab, ou null. */
  blocker: LabBlocker | null;
  message: string;
  /** Une opération est en cours sur un lab. */
  busy: boolean;
  startedAt: string | null;
  services: LabServiceView[];
  scenarios: LabScenarioView[];
}
