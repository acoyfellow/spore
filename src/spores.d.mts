export type SporeCategory = "experiments" | "mcp-swarms" | "storage-time" | "toolchains";
export type SporeSurface = "stage" | "terminal";

export interface SporeCategoryMeta {
  readonly id: "all" | SporeCategory;
  readonly label: string;
}

export interface SporeCatalogEntry {
  readonly id: string;
  readonly index: string;
  readonly name: string;
  readonly category: SporeCategory;
  readonly surface: SporeSurface;
  readonly featured: boolean;
  readonly verb: string;
  readonly tools: readonly string[];
  readonly tagline: string;
  readonly ready: boolean;
  readonly starters: readonly string[];
}

export declare const SPORE_CATEGORIES: readonly SporeCategoryMeta[];
export declare const SPORES: readonly SporeCatalogEntry[];
export declare function getSporeById(id: string): SporeCatalogEntry | null;
