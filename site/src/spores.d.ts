declare module "*spores.mjs" {
  export interface SporeRecord {
    readonly id: string;
    readonly index: string;
    readonly name: string;
    readonly tools: readonly string[];
    readonly tagline: string;
    readonly ready: boolean;
    readonly starters: readonly string[];
  }
  export const SPORES: readonly SporeRecord[];
}
