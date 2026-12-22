import { z } from 'zod';
import type { OllamaStatusView } from '@mjh/shared';
import type { ChatMessage } from '../sims/chat-target.ts';

/**
 * Client Ollama minimal (Phase 4, facultatif). Garanties :
 *  - adresse de boucle locale uniquement (vérifiée par config.ts), aucune redirection suivie ;
 *  - les modèles « cloud » d'Ollama, exécutés chez un tiers, sont écartés : rien ne quitte la machine.
 */

const tagsSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number().default(0),
      remote_host: z.string().optional(),
      remote_model: z.string().optional(),
    }),
  ),
});
const chatSchema = z.object({ message: z.object({ content: z.string() }) });

const isRemote = (m: z.infer<typeof tagsSchema>['models'][number]) =>
  Boolean(m.remote_host || m.remote_model) || /[:-]cloud$/.test(m.name);

export class OllamaClient {
  constructor(
    private readonly baseUrl: string | null,
    private readonly timeoutMs = 120_000,
  ) {}

  private async request(path: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const message = z.object({ error: z.string() }).safeParse(data);
      throw new Error(`Ollama a répondu ${res.status}${message.success ? ` : ${message.data.error}` : ''}`);
    }
    return data;
  }

  async status(): Promise<OllamaStatusView> {
    if (!this.baseUrl) return { state: 'disabled', message: 'Ollama est désactivé (MJH_OLLAMA_URL=off).', models: [] };
    try {
      const { models } = tagsSchema.parse(await this.request('/api/tags', {}, 2000));
      const local = models.filter((m) => !isRemote(m)).map((m) => ({ name: m.name, size: m.size }));
      return {
        state: 'ok',
        message: local.length ? `${local.length} modèle(s) local(aux).` : 'Aucun modèle local : lance « ollama pull llama3.2:3b ».',
        models: local,
      };
    } catch {
      return { state: 'unavailable', message: `Ollama ne répond pas sur ${this.baseUrl}. Le simulateur suffit pour toute la room.`, models: [] };
    }
  }

  async chat(model: string, system: string, messages: ChatMessage[], seed: number, signal?: AbortSignal): Promise<string> {
    const data = await this.request(
      '/api/chat',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [{ role: 'system', content: system }, ...messages],
          options: { seed, temperature: 0.8, num_predict: 300 },
        }),
      },
      this.timeoutMs,
      signal,
    );
    return chatSchema.parse(data).message.content;
  }
}
