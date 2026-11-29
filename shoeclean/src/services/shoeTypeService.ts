/**
 * Loads the active shoe types managed in the Web Admin.
 * Falls back to the 4 approved types instantly when the backend is unreachable.
 */

import { AppConfig, DEFAULT_SHOE_CATEGORIES } from '../constants';
import { ShoeCategory } from '../types';

const FETCH_TIMEOUT_MS = 4000;

interface ApiShoeType {
  id: string;
  name: string;
  description?: string;
  badge?: string;
  materialCareNote?: string;
  imageKey?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
}

let lastKnownShoeTypes: ShoeCategory[] = DEFAULT_SHOE_CATEGORIES;

const ICONS: Record<string, string> = {
  leather: 'shield-checkmark',
  canvas: 'leaf',
  mesh: 'walk',
  synthetic: 'footsteps',
};

function toShoeCategory(item: ApiShoeType): ShoeCategory {
  const fallback = DEFAULT_SHOE_CATEGORIES.find((c) => c.id === item.id);
  return {
    id: item.id,
    name: item.name,
    description: item.description || fallback?.description || '',
    badge: item.badge || fallback?.badge || 'Fine Mist Care',
    icon: ICONS[item.imageKey || item.id] || 'footsteps',
    materialCareNote: item.materialCareNote || fallback?.materialCareNote || '',
    imageKey: item.imageKey || fallback?.imageKey || undefined,
    imageUrl: item.imageUrl || undefined,
  };
}

/** The most recent list (backend result or the built-in defaults), for instant first render. */
export function getCachedShoeTypes(): ShoeCategory[] {
  return lastKnownShoeTypes;
}

/** GET /api/public/shoe-types with a short timeout; never throws. */
export async function fetchShoeTypes(): Promise<ShoeCategory[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${AppConfig.apiBaseUrl}/public/shoe-types`, {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { shoeTypes?: ApiShoeType[] };
    const list = (json.shoeTypes || []).filter((s) => s.isActive !== false).map(toShoeCategory);
    if (list.length > 0) {
      lastKnownShoeTypes = list;
    }
    return lastKnownShoeTypes;
  } catch (err) {
    console.warn('[ShoeTypes] Using offline shoe types:', (err as Error).message);
    return lastKnownShoeTypes;
  } finally {
    clearTimeout(timer);
  }
}
