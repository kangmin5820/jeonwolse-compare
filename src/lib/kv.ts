/**
 * 호출 제한·잠금·캐시에 쓰는 키-값 저장소.
 * 운영에서는 인스턴스 간에 공유되는 저장소가 필요하다(명세 6.5·16.8).
 * CACHE_BACKEND_URL/TOKEN이 없으면 프로세스 메모리를 쓰는데, 이는 개발용이며
 * 인스턴스가 여러 개인 운영 환경에서는 보호장치로 볼 수 없다.
 */
export interface KvStore {
  /** 인스턴스 간 공유 여부. false면 개발용 메모리 저장소다 */
  readonly shared: boolean;
  incrBy(key: string, amount: number, ttlSeconds: number): Promise<number>;
  /** 키가 없을 때만 쓴다. 썼으면 true */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

type Entry = { value: string; expiresAt: number };

export class MemoryKv implements KvStore {
  readonly shared = false;
  private readonly map = new Map<string, Entry>();
  constructor(private readonly now: () => number = Date.now) {}

  private read(key: string): Entry | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.map.delete(key);
      return null;
    }
    return entry;
  }

  async incrBy(key: string, amount: number, ttlSeconds: number): Promise<number> {
    const entry = this.read(key);
    const next = (entry ? Number(entry.value) : 0) + amount;
    this.map.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? this.now() + ttlSeconds * 1000 });
    if (this.map.size > 10_000) this.sweep();
    return next;
  }

  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (this.read(key)) return false;
    this.map.set(key, { value, expiresAt: this.now() + ttlSeconds * 1000 });
    return true;
  }

  async get(key: string): Promise<string | null> {
    return this.read(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.map.set(key, { value, expiresAt: this.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.map.delete(key);
  }

  private sweep(): void {
    const now = this.now();
    for (const [key, entry] of this.map) if (entry.expiresAt <= now) this.map.delete(key);
  }
}

/**
 * Upstash Redis REST 호환 저장소. 명령을 JSON 배열로 POST한다.
 * 실제 백엔드에 연결한 검증은 아직 하지 않았다(README의 미검증 항목 참고).
 */
export class RestRedisKv implements KvStore {
  readonly shared = true;
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  private async command<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${this.url.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`kv backend ${response.status}`);
    return (await response.json()) as T;
  }

  async incrBy(key: string, amount: number, ttlSeconds: number): Promise<number> {
    const result = await this.command<{ result: number }[]>("/pipeline", [
      ["INCRBY", key, amount],
      ["EXPIRE", key, ttlSeconds, "NX"],
    ]);
    return Number(result[0]?.result);
  }

  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.command<{ result: string | null }>("", ["SET", key, value, "EX", ttlSeconds, "NX"]);
    return result.result === "OK";
  }

  async get(key: string): Promise<string | null> {
    return (await this.command<{ result: string | null }>("", ["GET", key])).result;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.command("", ["SET", key, value, "EX", ttlSeconds]);
  }

  async del(key: string): Promise<void> {
    await this.command("", ["DEL", key]);
  }
}

let singleton: KvStore | null = null;

export function getKv(): KvStore {
  if (singleton) return singleton;
  const url = process.env.CACHE_BACKEND_URL;
  const token = process.env.CACHE_BACKEND_TOKEN;
  singleton = url && token ? new RestRedisKv(url, token) : new MemoryKv();
  return singleton;
}
