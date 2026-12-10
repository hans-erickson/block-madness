// Local persistence (REQ-032, DES-015). Survives missing or throwing storage.
// Saves are keyed by each level's stable id (REQ-073, DES-034). The 50-level campaign's ids are its
// numbers 1..50, the keys of every save made before ids, so old saves read unchanged.
export interface SaveData {
  best: Record<string, 1 | 2 | 3>;
  /** Levels whose gem was collected (REQ-075); kept forever once set. */
  gems: Record<string, true>;
  /** Mad money earned in this level set (REQ-082). */
  money: number;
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
  private data: SaveData = { best: {}, gems: {}, money: 0, muted: false };
  /** `key` keeps a separate save, e.g. for the concept preview levels (DEC-031). */
  constructor(private kv: KV | null = defaultStorage(), private key = STORE_KEY) {
    try {
      const raw = this.kv?.getItem(this.key);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          this.data.best = typeof d.best === 'object' && d.best ? d.best : {};
          this.data.muted = !!d.muted;
          this.data.gems = typeof d.gems === 'object' && d.gems ? d.gems : {};
          this.data.money = Number.isFinite(d.money) && d.money > 0 ? Math.floor(d.money) : 0;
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
  gem(id: LevelId): boolean {
    return this.data.gems[String(id)] === true;
  }
  /** A gem counts the moment it breaks, even if the attempt then fails (REQ-074, DEC-039). */
  collectGem(id: LevelId): void {
    if (this.gem(id)) return;
    this.data.gems[String(id)] = true;
    this.save();
  }
  money(): number {
    return this.data.money;
  }
  /** Earned money is saved at once, so an attempt that later fails keeps it (REQ-082). */
  addMoney(n: number): void {
    if (!(n > 0)) return;
    this.data.money += Math.floor(n);
    this.save();
  }
  gemCount(ids: LevelId[]): number {
    return ids.filter((id) => this.gem(id)).length;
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
