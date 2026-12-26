import { env as cloudflareEnv } from 'cloudflare:workers';
/** Reads mutable site settings from D1 at request time, with bundled JSON as a migration fallback. */
export async function readRuntimeSetting<T>(locals: any, key: string, fallback: T): Promise<T> {
  const db = cloudflareEnv.DB;
  if (!db) return fallback;
  try {
    const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind(key).first();
    if (!row?.setting_json) return fallback;
    return JSON.parse(row.setting_json) as T;
  } catch {
    return fallback;
  }
}
