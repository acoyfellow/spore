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
  readonly tools: ReadonlyArray<string>;
  readonly tagline: string;
  readonly ready: boolean;
  readonly starters: ReadonlyArray<string>;
}

export declare const SPORE_CATEGORIES: ReadonlyArray<SporeCategoryMeta>;
export declare const SPORES: ReadonlyArray<SporeCatalogEntry>;
export declare function getSporeById(id: string): SporeCatalogEntry | null;
