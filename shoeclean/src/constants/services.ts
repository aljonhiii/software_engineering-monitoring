/**
 * Service definitions, shoe categories, and pricing.
 * Central configuration — single source of truth for all customer offerings.
 *
 * The Shoe Care Station is brushless: shoes hang as a pair on two hooks and are treated
 * with fine mist from two separate lanes (Disinfectant via Pump S, Deodorizer via Pump D),
 * plus an optional warm-air Dryer (DC fan + heating element).
 */

import { CleaningService, ServiceAddon, ShoeCategory, ShoeCategoryId } from '../types';

/** Uniform price shown on every shoe type card (the price of one cleaning lane). */
export const SHOE_BASE_PRICE = 20;

/** The 4 approved shoe types. Used instantly offline while the backend list loads. */
export const DEFAULT_SHOE_CATEGORIES: ShoeCategory[] = [
  {
    id: 'leather',
    name: 'Leather Shoes',
    description: 'Dress shoes, leather sneakers, school shoes',
    badge: 'Gentle Mist Care',
    icon: 'shield-checkmark',
    imageKey: 'leather',
    materialCareNote: 'Low-moisture fine mist keeps leather linings fresh without soaking.',
  },
  {
    id: 'canvas',
    name: 'Canvas Shoes',
    description: 'Canvas sneakers, casual shoes',
    badge: 'Breathable Mist Care',
    icon: 'leaf',
    imageKey: 'canvas',
    materialCareNote: 'Breathable canvas takes the mist evenly and dries quickly with warm air.',
  },
  {
    id: 'mesh',
    name: 'Mesh Shoes',
    description: 'Running shoes, basketball shoes',
    badge: 'Airflow Mist Care',
    icon: 'walk',
    imageKey: 'mesh',
    materialCareNote: 'Open mesh lets mist and warm air circulate through the whole shoe.',
  },
  {
    id: 'synthetic',
    name: 'Synthetic Shoes',
    description: 'PU leather sneakers, sports shoes',
    badge: 'Surface Safe Mist',
    icon: 'footsteps',
    imageKey: 'synthetic',
    materialCareNote: 'Synthetic uppers stay dry outside while the mist treats the inside.',
  },
];

/** @deprecated kept for older imports — use DEFAULT_SHOE_CATEGORIES or fetchShoeTypes() */
export const SHOE_CATEGORIES = DEFAULT_SHOE_CATEGORIES;

export const CLEANING_SERVICES: CleaningService[] = [
  {
    id: 'disinfectant',
    name: 'Disinfectant',
    description:
      'Fine-mist sanitizing spray that targets germs, bacteria and fungi inside the shoe cavity, lining and insoles.',
    price: 20,
    durationMinutes: 2,
    features: [
      'Targets germs, bacteria and fungi',
      'Mists the lining and insoles',
      'Dedicated Pump S, never mixed',
    ],
    icon: 'shield-checkmark-outline',
    pump: 'S',
  },
  {
    id: 'deodorizer',
    name: 'Deodorizer',
    description: 'Fine-mist odor-neutralizing spray that clears sweat and stale smells from inside the shoe.',
    price: 20,
    durationMinutes: 2,
    features: [
      'Neutralizes sweat and stale odors',
      'Leaves the inside smelling fresh',
      'Dedicated Pump D, never mixed',
    ],
    icon: 'leaf-outline',
    pump: 'D',
  },
];

export const DRYER_ADDON_ID = 'dryer';

export const SERVICE_ADDONS: ServiceAddon[] = [
  {
    id: DRYER_ADDON_ID,
    name: 'Dryer',
    description: 'Warm-air drying cycle using the DC fan and heating element, aimed into each shoe opening.',
    price: 20,
    icon: 'thermometer-outline',
    durationMinutes: 2,
  },
];

/** Currency symbol used throughout the app */
export const CURRENCY_SYMBOL = '₱';

/** Total = every selected cleaning lane (₱20 each) + selected add-ons (Dryer ₱20). */
export function calculateTotal(services: CleaningService[], addons: ServiceAddon[]): number {
  const servicesPrice = services.reduce((sum, service) => sum + service.price, 0);
  const addonsPrice = addons.reduce((sum, addon) => sum + addon.price, 0);
  return servicesPrice + addonsPrice;
}

/** Sum of the cleaning lanes only (what the backend calls basePrice). */
export function calculateServicesPrice(services: CleaningService[]): number {
  return services.reduce((sum, service) => sum + service.price, 0);
}

/** "Disinfectant", "Deodorizer" or "Disinfectant + Deodorizer" */
export function describeServices(services: CleaningService[]): string {
  return services.length > 0 ? services.map((s) => s.name).join(' + ') : 'No cleaning selected';
}

/** Selected services in hardware order (Pump S always runs before Pump D). */
export function sortServicesForCycle(services: CleaningService[]): CleaningService[] {
  const order: Record<string, number> = { disinfectant: 0, deodorizer: 1 };
  return [...services].sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
}

/** Total treatment minutes: each lane runs on its own, then the optional dryer. */
export function calculateCycleMinutes(services: CleaningService[], addons: ServiceAddon[]): number {
  const lanes = services.reduce((sum, s) => sum + s.durationMinutes, 0);
  const extras = addons.reduce((sum, a) => sum + (a.durationMinutes ?? 0), 0);
  return lanes + extras;
}

/** Short care note shown for the selected shoe type */
export function getCategoryCareHint(categoryId?: ShoeCategoryId): string {
  const match = DEFAULT_SHOE_CATEGORIES.find((c) => c.id === categoryId);
  return match
    ? `${match.name}: ${match.materialCareNote}`
    : 'Fine mist treats the inside of both shoes while they hang on the hooks.';
}
