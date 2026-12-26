import { LocalBackend } from './localBackend';
import { SupabaseBackend } from './supabaseBackend';
import type { GameBackend } from './backend';

let cached: GameBackend | null = null;

/**
 * Backend selection:
 * - Supabase when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 * - Bundled local multiplayer server otherwise, so the game runs immediately.
 */
export function getBackend(): GameBackend {
  if (cached) return cached;
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (url && key && /^https?:\/\//.test(url) && !url.includes('your-project')) {
    cached = new SupabaseBackend(url, key);
  } else {
    cached = new LocalBackend();
  }
  return cached;
}

export function backendKindLabel(): string {
  return getBackend().kind === 'supabase' ? 'Supabase cloud' : 'Local multiplayer server';
}
