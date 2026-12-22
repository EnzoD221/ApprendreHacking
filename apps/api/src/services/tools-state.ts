import { and, eq } from 'drizzle-orm';
import { toolsState } from '@mjh/db';
import type { AppContext } from '../context.ts';

const MAX_STATE_BYTES = 256 * 1024;

export function getToolState(ctx: AppContext, roomId: number, tool: string): Record<string, unknown> {
  const row = ctx.db
    .select()
    .from(toolsState)
    .where(and(eq(toolsState.profileId, ctx.profileId), eq(toolsState.roomId, roomId), eq(toolsState.tool, tool)))
    .get();
  return row ? (JSON.parse(row.stateJson) as Record<string, unknown>) : {};
}

export function setToolState(ctx: AppContext, roomId: number, tool: string, state: Record<string, unknown>): void {
  const stateJson = JSON.stringify(state);
  if (Buffer.byteLength(stateJson) > MAX_STATE_BYTES) {
    throw new Error(`état de l'outil trop volumineux (> ${MAX_STATE_BYTES} octets)`);
  }
  const updatedAt = ctx.clock().toISOString();
  ctx.db
    .insert(toolsState)
    .values({ profileId: ctx.profileId, roomId, tool, stateJson, updatedAt })
    .onConflictDoUpdate({
      target: [toolsState.profileId, toolsState.roomId, toolsState.tool],
      set: { stateJson, updatedAt },
    })
    .run();
}
