import type { App } from 'astro';

/** Reads mutable site settings from D1 at request time, with bundled JSON as a migration fallback. */
export async function readRuntimeSetting<T>(locals: App.Locals, key: string, fallback: T): Promise<T> {
  const db = ((locals as any).runtime?.env ?? {}).DB;
  if (!db) return fallback;
  try {
    const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind(key).first();
    if (!row?.setting_json) return fallback;
    return JSON.parse(row.setting_json) as T;
  } catch {
    return fallback;
  }
}
