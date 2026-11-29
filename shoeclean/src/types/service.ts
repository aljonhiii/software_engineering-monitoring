/**
 * Cleaning service and shoe category type definitions.
 * Central source of truth for all service-related data structures.
 */

/**
 * Shoe type id. The 4 approved types are 'leather' | 'canvas' | 'mesh' | 'synthetic',
 * but the Web Admin can add more for future hardware upgrades, so any string is allowed.
 */
export type ShoeCategoryId = string;

/** A shoe category definition */
export interface ShoeCategory {
  id: ShoeCategoryId;
  name: string;
  description: string;
  badge: string;
  icon: string;
  materialCareNote: string;
  /** Remote URL, /shoes/... path on the web server, or data URI set in the Web Admin */
  imageUrl?: string;
  /** Bundled image key (leather | canvas | mesh | synthetic) */
  imageKey?: string;
}

/** The two non-mixing liquid lanes of the Shoe Care Station */
export type ServiceTier = 'disinfectant' | 'deodorizer';

/** A cleaning service option */
export interface CleaningService {
  id: ServiceTier;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  features: string[];
  icon: string;
  /** Dedicated pump that sprays this solution */
  pump: 'S' | 'D';
  suitableCategories?: ShoeCategoryId[];
  careNote?: string;
}

/** An optional add-on to a cleaning service */
export interface ServiceAddon {
  id: string;
  name: string;
  description: string;
  price: number;
  icon: string;
  durationMinutes?: number;
}
