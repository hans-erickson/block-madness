// Local persistence (REQ-032, DES-015). Survives missing or throwing storage.
// Saves are keyed by each level's stable id (REQ-073, DES-034). The 50-level campaign's ids are its
// numbers 1..50, the keys of every save made before ids, so old saves read unchanged.
export interface SaveData {
  best: Record<string, 1 | 2 | 3>;
  muted: boolean;
}
export type LevelId = string | number;
export const STORE_KEY = 'block-madness.v1';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function defaultStorage(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export class Store {
  private data: SaveData = { best: {}, muted: false };
  /** `key` keeps a separate save, e.g. for the concept preview levels (DEC-031). */
  constructor(private kv: KV | null = defaultStorage(), private key = STORE_KEY) {
    try {
      const raw = this.kv?.getItem(this.key);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          this.data.best = typeof d.best === 'object' && d.best ? d.best : {};
          this.data.muted = !!d.muted;
        }
      }
    } catch {
      /* corrupt or unavailable: start fresh in memory */
    }
  }
  private save(): void {
    try {
      this.kv?.setItem(this.key, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked: keep in memory */
    }
  }
  best(id: LevelId): 1 | 2 | 3 | undefined {
    return this.data.best[String(id)];
  }
  record(id: LevelId, s: 1 | 2 | 3): void {
    const old = this.best(id) ?? 0;
    if (s > old) this.data.best[String(id)] = s;
    this.save();
  }
  get muted(): boolean {
    return this.data.muted;
  }
  set muted(m: boolean) {
    this.data.muted = m;
    this.save();
  }
}

/** Levels unlock in order: the first always, each later one once the one before it has stars (REQ-032). */
export function unlockedAt(store: Pick<Store, 'best'>, ids: LevelId[], n: number): boolean {
  return n === 1 || (n >= 2 && n <= ids.length && store.best(ids[n - 2]) !== undefined);
}
