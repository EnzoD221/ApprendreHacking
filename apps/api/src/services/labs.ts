import { createHash } from 'node:crypto';
import { and, asc, eq, gte, isNotNull } from 'drizzle-orm';
import { rooms, troubleshootingEvents } from '@mjh/db';
import { internalSubnet, labSpecSchema, type LabServiceSpec, type LabSpec, type LabView, type TerminalStatus } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { HttpError, notFound } from '../errors.ts';
import { DockerError, dockerHelp, type DockerApi, type ManagedContainer } from './docker.ts';
import { recordEvent } from './events.ts';
import { IMAGE_LABEL } from './lab-images.ts';
import { detectObstacle, type LabCommand } from './lab-obstacles.ts';
import { getRoomBySlug } from './progress.ts';
import { MANAGED_LABEL, ROLE_LABEL, type TerminalService } from './terminal.ts';

/**
 * Labs dynamiques (Phase 5) : crée et supprime les cibles d'une room dans Docker.
 * Docker est la seule source de vérité : l'état est relu dans les labels des conteneurs, rien n'est dupliqué en base.
 * Le navigateur ne fournit qu'un slug de room et des identifiants de scénarios déclarés dans room.yaml.
 */

export const LAB_ROLE = 'lab';
const ROOM_LABEL = 'monjeuhack.room';
const SERVICE_LABEL = 'monjeuhack.service';
const SCENARIOS_LABEL = 'monjeuhack.scenarios';
/** Empreinte de la définition du lab : un contenu modifié recrée les conteneurs au prochain démarrage. */
const SPEC_LABEL = 'monjeuhack.spec';
/** Réseau créé par Docker Compose (« pnpm lab:up »), partagé avec l'AttackBox. */
export const LAB_NETWORK = 'monjeuhack_lab_net';

interface RoomLab {
  id: number;
  slug: string;
  title: string;
  spec: LabSpec;
}
type Snapshot = { terminal: TerminalStatus; containers: ManagedContainer[]; problem: Pick<LabView, 'blocker' | 'message'> | null };

const containerName = (slug: string, service: string) => `mjh-lab-${slug}-${service}`;
const networkName = (slug: string) => `mjh-net-${slug}`;
const scenariosOf = (c: ManagedContainer) => (c.labels[SCENARIOS_LABEL] ?? '').split(',').filter(Boolean);

export class LabService {
  private busy = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly docker: DockerApi,
    private readonly terminal: TerminalService,
  ) {}

  /* ---------- Lecture ---------- */

  async list(): Promise<LabView[]> {
    const rows = this.ctx.db
      .select()
      .from(rooms)
      .where(and(eq(rooms.isPublished, true), isNotNull(rooms.labSpecJson)))
      .orderBy(asc(rooms.difficulty), asc(rooms.title))
      .all();
    const snap = await this.snapshot();
    return rows.map((r) => this.view(toLab(r), snap));
  }

  async get(slug: string): Promise<LabView> {
    const lab = this.room(slug);
    return this.view(lab, await this.snapshot());
  }

  private room(slug: string): RoomLab {
    const row = getRoomBySlug(this.ctx, slug);
    if (!row.labSpecJson) throw notFound(`Lab de la room « ${slug} »`);
    return toLab(row);
  }

  private async snapshot(): Promise<Snapshot> {
    const terminal = await this.terminal.status();
    if (terminal.docker !== 'ok') return { terminal, containers: [], problem: { blocker: 'docker', message: terminal.message } };
    const containers = await this.guard(() => this.docker.listContainers({ [MANAGED_LABEL]: 'true', [ROLE_LABEL]: LAB_ROLE }));
    // Une AttackBox arrêtée sera démarrée avec le lab ; absente ou étrangère, elle bloque.
    if (!['running', 'stopped'].includes(terminal.attackbox)) {
      return { terminal, containers, problem: { blocker: 'lab_up', message: terminal.message } };
    }
    const net = await this.guard(() => this.docker.inspectNetwork(LAB_NETWORK));
    if (!net) {
      return { terminal, containers, problem: { blocker: 'lab_up', message: `Le réseau ${LAB_NETWORK} n'existe pas encore : lance « pnpm lab:up ».` } };
    }
    if (!net.internal) {
      return {
        terminal,
        containers,
        problem: { blocker: 'network', message: `Le réseau ${LAB_NETWORK} n'est pas isolé (« internal ») : aucun lab ne sera démarré. Supprime-le, puis relance « pnpm lab:up ».` },
      };
    }
    return { terminal, containers, problem: null };
  }

  private view(lab: RoomLab, snap: Snapshot): LabView {
    const mine = snap.containers.filter((c) => c.labels[ROOM_LABEL] === lab.slug);
    const services = lab.spec.services.map((s) => {
      const c = mine.find((x) => x.labels[SERVICE_LABEL] === s.name);
      return {
        name: s.name,
        title: s.title,
        hostname: s.hostname,
        state: !c ? ('missing' as const) : c.running ? ('running' as const) : ('stopped' as const),
        // L'adresse interne n'est pas envoyée au cockpit : la trouver fait partie de la mission.
        ip: s.ip ?? null,
      };
    });
    const up = services.filter((s) => s.state === 'running').length;
    const state = up === services.length ? 'running' : mine.length > 0 ? 'partial' : 'stopped';
    const active = new Set(mine.flatMap(scenariosOf));
    const messages = {
      running: 'Lab démarré.',
      partial: "Une partie des conteneurs est arrêtée. Réinitialise le lab pour repartir d'un état propre.",
      stopped: 'Lab arrêté.',
    };
    return {
      roomSlug: lab.slug,
      roomTitle: lab.title,
      docker: snap.terminal.docker,
      attackbox: snap.terminal.attackbox,
      state,
      blocker: snap.problem?.blocker ?? null,
      message: snap.problem?.message ?? messages[state],
      busy: this.busy,
      startedAt: mine.length ? new Date(Math.min(...mine.map((c) => c.createdAt * 1000))).toISOString() : null,
      services,
      scenarios: lab.spec.scenarios.map(({ id, kind, title, description, required }) => ({
        id,
        kind,
        title,
        description,
        required,
        active: mine.length ? active.has(id) : required,
      })),
    };
  }

  /* ---------- Actions ---------- */

  /** Démarre le lab. Sans effet s'il tourne déjà avec la même définition et les mêmes scénarios. */
  start(slug: string, scenarios: string[]): Promise<LabView> {
    return this.launch(slug, scenarios, false);
  }

  /** Détruit puis recrée toutes les cibles du lab. */
  reset(slug: string, scenarios: string[]): Promise<LabView> {
    return this.launch(slug, scenarios, true);
  }

  async stop(slug: string): Promise<LabView> {
    const lab = this.room(slug);
    await this.exclusive(async () => {
      await this.requireDocker();
      await this.teardown(slug);
    });
    return this.get(lab.slug);
  }

  async stopAll(): Promise<LabView[]> {
    await this.exclusive(async () => {
      await this.requireDocker();
      const containers = await this.docker.listContainers({ [MANAGED_LABEL]: 'true', [ROLE_LABEL]: LAB_ROLE });
      for (const slug of new Set(containers.map((c) => c.labels[ROOM_LABEL]))) if (slug) await this.teardown(slug);
    });
    return this.list();
  }

  private async launch(slug: string, requested: string[], force: boolean): Promise<LabView> {
    const lab = this.room(slug);
    const unknown = requested.find((id) => !lab.spec.scenarios.some((s) => s.id === id));
    if (unknown !== undefined) throw new HttpError(400, 'unknown_scenario', `Scénario inconnu pour cette room : ${unknown}`);
    const active = lab.spec.scenarios.filter((s) => s.required || requested.includes(s.id));
    const activeIds = active.map((s) => s.id).join(',');
    const specHash = createHash('sha256').update(JSON.stringify(lab.spec)).digest('hex').slice(0, 16);

    await this.exclusive(async () => {
      const snap = await this.snapshot();
      if (snap.problem) throw new HttpError(snap.problem.blocker === 'docker' ? 503 : 409, `lab_${snap.problem.blocker}`, snap.problem.message);
      const mine = snap.containers.filter((c) => c.labels[ROOM_LABEL] === slug);
      const upToDate =
        mine.length === lab.spec.services.length &&
        mine.every((c) => c.running && c.labels[SPEC_LABEL] === specHash && c.labels[SCENARIOS_LABEL] === activeIds);
      if (upToDate && !force) return;

      // Tout est contrôlé AVANT de toucher à quoi que ce soit.
      await this.checkImages(lab.spec);
      await this.checkNames(lab);
      if (snap.terminal.attackbox === 'stopped') await this.terminal.startAttackbox();
      await this.teardown(slug);
      try {
        await this.create(lab, { [SPEC_LABEL]: specHash, [SCENARIOS_LABEL]: activeIds }, active);
      } catch (err) {
        await this.teardown(slug).catch(() => undefined); // jamais de lab à moitié créé
        throw err;
      }
    });
    return this.get(slug);
  }

  private async checkImages(spec: LabSpec): Promise<void> {
    for (const image of new Set(spec.services.map((s) => s.image))) {
      const labels = await this.docker.inspectImage(image);
      if (!labels) throw new HttpError(409, 'lab_build', `L'image « ${image} » n'est pas construite : lance « pnpm lab:build » (quelques minutes la première fois).`);
      if (labels[MANAGED_LABEL] !== 'true' || labels[IMAGE_LABEL] !== image) {
        throw new HttpError(409, 'lab_foreign_image', `L'image « ${image} » n'a pas été construite par MonJeuHack : elle ne sera pas lancée. Relance « pnpm lab:build ».`);
      }
    }
  }

  /** Refuse de toucher à un conteneur ou un réseau de même nom qui ne vient pas de MonJeuHack. */
  private async checkNames(lab: RoomLab): Promise<void> {
    const refuse = (what: string) => {
      throw new HttpError(409, 'lab_foreign', `${what} existe déjà et n'appartient pas à ce lab : il ne sera pas modifié. Renomme-le ou supprime-le.`);
    };
    for (const s of lab.spec.services) {
      const name = containerName(lab.slug, s.name);
      const c = await this.docker.inspectContainer(name);
      if (c && !this.owns(c.labels, lab.slug)) refuse(`Le conteneur « ${name} »`);
    }
    const net = await this.docker.inspectNetwork(networkName(lab.slug));
    if (net && !this.owns(net.labels, lab.slug)) refuse(`Le réseau « ${net.name} »`);
  }

  private owns(labels: Record<string, string>, slug: string): boolean {
    return labels[MANAGED_LABEL] === 'true' && labels[ROLE_LABEL] === LAB_ROLE && labels[ROOM_LABEL] === slug;
  }

  private async create(lab: RoomLab, extra: Record<string, string>, active: LabSpec['scenarios']): Promise<void> {
    const base = { [MANAGED_LABEL]: 'true', [ROLE_LABEL]: LAB_ROLE, [ROOM_LABEL]: lab.slug };
    const internal = lab.spec.services.find((s) => s.internal_ip)?.internal_ip;
    const internalNet = networkName(lab.slug);
    if (internal) await this.docker.createInternalNetwork(internalNet, internalSubnet(internal), base);

    const create = async (s: LabServiceSpec): Promise<string> => {
      const main = s.ip ? { name: LAB_NETWORK, ip: s.ip } : { name: internalNet, ip: s.internal_ip! };
      const id = await this.docker.createContainer({
        name: containerName(lab.slug, s.name),
        image: s.image,
        hostname: s.hostname,
        labels: { ...base, ...extra, [SERVICE_LABEL]: s.name },
        chaos: active.filter((sc) => sc.service === s.name).map((sc) => sc.kind),
        network: { ...main, alias: s.hostname },
      });
      if (s.ip && s.internal_ip) await this.docker.connectNetwork(internalNet, id, s.internal_ip, s.hostname);
      return id;
    };
    const ids: string[] = [];
    for (const s of lab.spec.services) ids.push(await create(s));
    for (const id of ids) await this.docker.startContainer(id);
  }

  private async teardown(slug: string): Promise<void> {
    const containers = await this.docker.listContainers({ [MANAGED_LABEL]: 'true', [ROLE_LABEL]: LAB_ROLE, [ROOM_LABEL]: slug });
    await Promise.all(containers.filter((c) => this.owns(c.labels, slug)).map((c) => this.docker.removeContainer(c.id)));
    const net = await this.docker.inspectNetwork(networkName(slug));
    if (net && this.owns(net.labels, slug)) await this.docker.removeNetwork(net.id);
  }

  private async requireDocker(): Promise<void> {
    const health = await this.docker.health();
    if (health !== 'ok') throw new HttpError(503, 'lab_docker', dockerHelp(health, this.ctx.config.inContainer));
  }

  /** Une seule opération à la fois : un double clic ne crée pas deux labs. */
  private async exclusive(fn: () => Promise<void>): Promise<void> {
    if (this.busy) throw new HttpError(409, 'lab_busy', 'Une opération est déjà en cours sur un lab : patiente quelques secondes.');
    this.busy = true;
    try {
      await this.guard(fn);
    } finally {
      this.busy = false;
    }
  }

  /** Traduit une erreur Docker en message utile. */
  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof DockerError)) throw err;
      throw new HttpError(502, 'docker_error', explainDockerError(err));
    }
  }

  /* ---------- Obstacles rencontrés dans le terminal ---------- */

  /** Ajoute au journal l'obstacle rencontré, une fois par démarrage du lab. Renvoie son titre, ou null. */
  async observe(slug: string, cmd: LabCommand): Promise<string | null> {
    const row = this.ctx.db.select().from(rooms).where(eq(rooms.slug, slug)).get();
    if (!row?.labSpecJson) return null;
    const lab = toLab(row);
    // Filtre local d'abord : Docker n'est interrogé que si la commande ressemble à un obstacle.
    if (!detectObstacle(cmd, lab.spec, new Set(lab.spec.scenarios.map((s) => s.id)))) return null;
    const running = (await this.docker.listContainers({ [MANAGED_LABEL]: 'true', [ROLE_LABEL]: LAB_ROLE, [ROOM_LABEL]: slug })).filter((c) => c.running);
    const hit = detectObstacle(cmd, lab.spec, new Set(running.flatMap(scenariosOf)));
    if (!hit) return null;

    const since = new Date(Math.min(...running.map((c) => c.createdAt * 1000))).toISOString();
    const e = troubleshootingEvents;
    const already = this.ctx.db
      .select({ detail: e.detailJson })
      .from(e)
      .where(and(eq(e.profileId, this.ctx.profileId), eq(e.roomId, lab.id), eq(e.kind, hit.kind), gte(e.createdAt, since)))
      .all()
      .some((x) => (JSON.parse(x.detail) as { scenario?: string }).scenario === hit.id);
    if (already) return null;
    recordEvent(this.ctx, {
      roomId: lab.id,
      kind: hit.kind,
      severity: 'info',
      source: 'lab',
      detail: { scenario: hit.id, command: cmd.command },
      lessonMd: hit.lesson,
    });
    return hit.title;
  }
}

function toLab(row: typeof rooms.$inferSelect): RoomLab {
  return { id: row.id, slug: row.slug, title: row.title, spec: labSpecSchema.parse(JSON.parse(row.labSpecJson ?? '{}')) };
}

export function explainDockerError(err: DockerError): string {
  if (/pool overlaps/i.test(err.message)) {
    return "Le réseau interne du lab chevauche un réseau existant (VPN ou autre projet Docker). Coupe le VPN ou supprime l'autre réseau, puis réessaie.";
  }
  if (/address already in use/i.test(err.message)) return "Une adresse du lab est déjà prise par un autre conteneur du réseau lab_net. Arrête-le, puis réessaie.";
  if (err.statusCode === 503) return "Docker s'est arrêté pendant l'opération. Vérifie Docker Desktop, puis réessaie.";
  if (err.statusCode === 504) return "Docker met trop de temps à répondre. Attends quelques secondes, puis réessaie.";
  return `Docker a refusé l'opération : ${err.message}`;
}
