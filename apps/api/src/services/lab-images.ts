import type { LabImageId } from '@mjh/shared';
import type { ContainerSpec } from './docker.ts';

/**
 * Liste FERMÉE des images que l'API peut lancer, avec leurs limites. Ajouter une cible = ajouter une ligne ici,
 * un Dockerfile dans labs/targets/ et un service « images » dans docker-compose.yml.
 * L'API ne télécharge et ne construit jamais d'image : elles viennent de « pnpm lab:build ».
 */
export const LAB_IMAGES: Record<LabImageId, { ref: string; memoryMb: number; pids: number }> = {
  'lab-statut': { ref: 'monjeuhack/lab-statut:phase5', memoryMb: 128, pids: 64 },
  'lab-jetons': { ref: 'monjeuhack/lab-jetons:phase5', memoryMb: 128, pids: 64 },
  'lab-coffre': { ref: 'monjeuhack/lab-coffre:phase5', memoryMb: 128, pids: 64 },
  'lab-bastion': { ref: 'monjeuhack/lab-bastion:phase5', memoryMb: 128, pids: 64 },
};

export const IMAGE_LABEL = 'monjeuhack.image';

/** Corps de POST /containers/create. Rien n'y vient du navigateur ; aucun volume, aucun port publié. */
export function containerBody(spec: ContainerSpec): object {
  const image = LAB_IMAGES[spec.image];
  return {
    Image: image.ref,
    Hostname: spec.hostname.split('.')[0],
    Labels: spec.labels,
    Env: [`MJH_CHAOS=${spec.chaos.join(',')}`],
    HostConfig: {
      NetworkMode: spec.network.name,
      Privileged: false,
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      Tmpfs: { '/tmp': 'rw,noexec,nosuid,nodev,size=16m' },
      Memory: image.memoryMb * 1024 * 1024,
      MemorySwap: image.memoryMb * 1024 * 1024,
      NanoCpus: 500_000_000,
      PidsLimit: image.pids,
      Init: true,
      RestartPolicy: { Name: 'no' },
      LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
    },
    NetworkingConfig: { EndpointsConfig: { [spec.network.name]: endpoint(spec.network) } },
  };
}

export const endpoint = (n: { ip: string; alias: string }) => ({ IPAMConfig: { IPv4Address: n.ip }, Aliases: [n.alias] });
