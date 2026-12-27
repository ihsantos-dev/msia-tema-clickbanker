type D1Statement = {
  bind(...values: unknown[]): {
    first<T = unknown>(): Promise<T | null>;
  };
};
type D1DatabaseLike = {
  prepare(sql: string): D1Statement;
};

export const AI_GENERATIONS_PER_HOUR = 3;
export const AI_GENERATION_WINDOW_SECONDS = 60 * 60;

/**
 * Atomically consumes one shared admin generation slot in D1.
 * A fixed window prevents repeated requests from multiplying AI calls.
 */
export async function consumeAiGenerationSlot(
  db: D1DatabaseLike,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const row = await db.prepare(`
    INSERT INTO ai_generation_limits (scope, window_started_at, request_count)
    VALUES ('admin', ?, 1)
    ON CONFLICT(scope) DO UPDATE SET
      request_count = CASE
        WHEN ? - window_started_at >= ? THEN 1
        ELSE request_count + 1
      END,
      window_started_at = CASE
        WHEN ? - window_started_at >= ? THEN ?
        ELSE window_started_at
      END
    RETURNING request_count
  `).bind(
    nowSeconds,
    nowSeconds, AI_GENERATION_WINDOW_SECONDS,
    nowSeconds, AI_GENERATION_WINDOW_SECONDS, nowSeconds,
  ).first<{ request_count: number }>();

  const used = Number(row?.request_count ?? AI_GENERATIONS_PER_HOUR + 1);
  return { allowed: !!row && used <= AI_GENERATIONS_PER_HOUR, used, limit: AI_GENERATIONS_PER_HOUR };
}
