// Local persistence (REQ-032, DES-015). Survives missing or throwing storage.
export interface SaveData {
  best: Record<string, 1 | 2 | 3>;
  muted: boolean;
}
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
  best(levelIndex: number): 1 | 2 | 3 | undefined {
    return this.data.best[String(levelIndex)];
  }
  /** Level numbers are 1-based. Level 1 is always unlocked; N unlocks when N-1 is cleared. */
  unlocked(level: number): boolean {
    return level === 1 || this.best(level - 1) !== undefined;
  }
  record(level: number, s: 1 | 2 | 3): void {
    const old = this.best(level) ?? 0;
    if (s > old) this.data.best[String(level)] = s;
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
