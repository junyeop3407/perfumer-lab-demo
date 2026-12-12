/**
 * 보관함 목록(조합 5-6b · 찜 5-6c)을 기기에서 읽고 저장하는 공통 규칙. 화면을 모름 — LibraryContext가 감싼다.
 * - 읽기: 없음·빈 글자 → 빈 목록. 깨짐·모르는 버전 → 빈 목록 + 'restoreFailed' 한 번, 처음 덮어쓰기 전에 원본을 .backup 한 개에
 *   (백업이 실패하면 덮어쓰지 않음). 읽기 자체가 실패 → 이번 실행에는 쓰지 않음(진짜 목록을 지키려고), 바꿀 때 'cannotSave' 한 번.
 * - 저장은 바뀔 때마다 바로(모으지 않음), 차례대로, 그때의 최신 목록으로. 실패 → 목록은 이번 실행에 남기고 'cannotSave'(실행당 한 번).
 * - 읽기가 끝나기 전에는 바꾸기를 받지 않는다(중복·한도 검사를 건너뛰거나 지운 것이 되살아나지 않게). 화면은 ready 전에 버튼을 끈다.
 * - 자기 키 두 개(key, key.backup) 말고는 읽지도 쓰지도 않는다.
 */
import type { DraftStorage } from '../blend/draftStore';

export type LibraryNotice = 'restoreFailed' | 'cannotSave';
export type ListParse<T> = { status: 'empty' | 'ok' | 'corrupt' | 'unknownVersion'; items: T[] };
type Phase = 'loading' | 'loaded' | 'readFailed';

export abstract class ListKeeper<T> {
  private phase: Phase = 'loading';
  private list: T[] = [];
  private saveFailed = false;
  private backupRaw: string | null = null;
  private saving: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private started = false;
  private noticeValue: LibraryNotice | null = null;
  private cannotSaveShown = false;
  private listeners = new Set<() => void>();

  protected constructor(
    protected readonly storage: DraftStorage,
    protected readonly now: () => Date,
    private readonly cfg: { key: string; backupKey: string; label: string; limit: number; parse: (raw: string | null) => ListParse<T>; serialize: (items: T[]) => string },
  ) {}

  get items(): T[] {
    return this.list;
  }

  get ready(): boolean {
    return this.phase !== 'loading';
  }

  protected get loading(): boolean {
    return this.phase === 'loading';
  }

  /** 기기에 남길 수 있는지(읽기 실패·저장 실패 뒤에는 false) */
  get canPersist(): boolean {
    return this.phase === 'loaded' && !this.saveFailed;
  }

  get notice(): LibraryNotice | null {
    return this.noticeValue;
  }

  dismissNotice(): void {
    if (this.noticeValue === null) return;
    this.noticeValue = null;
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.reading = this.read();
  }

  whenSettled(): Promise<void> {
    return this.reading;
  }

  /** 지금까지 부른 저장이 끝날 때까지(테스트용) */
  flush(): Promise<void> {
    return this.saving;
  }

  /** 개발 모드 "가짜 채우기"(src/library/devSeed.ts): 한도를 넘기지 않게 넣고, 넣은 개수를 돌려준다 */
  addMany(items: readonly T[]): number {
    if (this.loading) return 0;
    const add = items.slice(0, Math.max(0, this.cfg.limit - this.list.length));
    if (add.length > 0) this.change([...this.list, ...add]);
    return add.length;
  }

  /** 개발 모드 "전부 지우기" */
  clear(): void {
    if (this.loading) return;
    this.change([]);
  }

  protected change(next: T[]): void {
    this.list = next;
    this.emit();
    if (this.phase === 'readFailed') {
      this.showCannotSave();
      this.emit();
      return;
    }
    if (this.phase === 'loaded') this.saving = this.saving.then(() => this.save());
  }

  private async read(): Promise<void> {
    const { key, label } = this.cfg;
    let raw: string | null;
    try {
      raw = await this.storage.getItem(key);
    } catch (e) {
      console.warn(`[library] ${label}을(를) 읽지 못해 이번 실행에는 저장하지 않습니다: ${(e as Error).message}`);
      this.phase = 'readFailed';
      this.emit();
      return;
    }
    const r = this.cfg.parse(raw);
    if (r.status === 'corrupt' || r.status === 'unknownVersion') {
      console.warn(`[library] 저장된 ${label}을(를) 읽지 못해(${r.status}) 빈 목록으로 시작합니다. 바꿀 때 원본을 백업합니다`);
      this.backupRaw = raw;
      this.noticeValue = 'restoreFailed';
    }
    this.list = r.items;
    this.phase = 'loaded';
    this.emit();
  }

  private async save(): Promise<void> {
    const { key, backupKey, label } = this.cfg;
    if (this.backupRaw !== null) {
      try {
        await this.storage.setItem(backupKey, this.backupRaw);
        this.backupRaw = null;
      } catch (e) {
        console.warn(`[library] 읽지 못한 ${label} 원본을 백업하지 못해 덮어쓰지 않습니다: ${(e as Error).message}`);
        this.saveFailed = true;
        this.showCannotSave();
        this.emit();
        return;
      }
    }
    try {
      await this.storage.setItem(key, this.cfg.serialize(this.list));
      this.saveFailed = false;
    } catch (e) {
      this.saveFailed = true;
      console.warn(`[library] ${label}을(를) 저장하지 못했습니다(이번 실행에는 남음): ${(e as Error).message}`);
      this.showCannotSave();
      this.emit();
    }
  }

  private showCannotSave(): void {
    if (this.cannotSaveShown) return;
    this.cannotSaveShown = true;
    this.noticeValue = 'cannotSave';
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
