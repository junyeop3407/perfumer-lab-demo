/**
 * 만들던 조합을 기기에서 읽고 저장한다(화면을 모름 — DraftContext가 감싼다). 5-6a, 2026-11-19 담당자 OK.
 * - 읽기: 없음·빈 글자 → 빈 상태(안내 없음). 깨짐·모르는 버전 → 빈 상태 + 안내 'restoreFailed' 한 번,
 *   처음 덮어쓸 때 원본을 DRAFT_BACKUP_KEY 한 개에 복사(백업이 실패하면 덮어쓰지 않음).
 *   읽기가 끝나기 전에 사용자가 바꿨으면 그 값을 지키고, 파일에 있던 원본은 덮어쓰기 전에 같은 백업 칸에 복사.
 *   읽기 전에는 flushNow()도 쓰지 않는다(진짜 파일 내용을 모르므로) — 읽기 직후 저장한다.
 * - 'cannotSave' 안내는 앱 실행당 한 번(닫은 뒤 계속 실패해도 다시 띄우지 않음, 담당자 지시 "안내 한 번").
 * - 읽기 자체가 실패(저장소 오류) → 진짜 초안을 덮어쓰지 않게 이번 실행에는 저장하지 않음. 바꿀 때 'cannotSave' 한 번.
 * - 저장: 바뀔 때 DRAFT_SAVE_DELAY_MS 모아 마지막 값만. flushNow()(앱이 뒤로 갈 때)는 기다리지 않고 바로.
 *   노트 0개면 키를 지운다(홈에 이어 하기 없음). 저장·지우기 실패 → 메모리에는 남기고 'cannotSave' 한 번, 다음 변경 때 다시 시도.
 * - 저장은 차례대로 한 번에 하나씩, 그때의 최신 값으로.
 * - 이 두 키(DRAFT_KEY, DRAFT_BACKUP_KEY) 말고는 읽지도 쓰지도 않는다.
 */
import { DRAFT_BACKUP_KEY, DRAFT_KEY, DRAFT_SAVE_DELAY_MS, EMPTY_STORED, parseDraft, serializeDraft, type DraftStorage, type StoredDraft } from './draftStore';

export type DraftNotice = 'restoreFailed' | 'cannotSave';
type Phase = 'loading' | 'loaded' | 'readFailed';

export class DraftKeeper {
  private phase: Phase = 'loading';
  private value: StoredDraft = EMPTY_STORED;
  private backupRaw: string | null = null;
  private dirty = false;
  private changedBeforeLoad = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private started = false;
  private noticeValue: DraftNotice | null = null;
  private cannotSaveShown = false;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: DraftStorage, private readonly delayMs = DRAFT_SAVE_DELAY_MS) {}

  get stored(): StoredDraft {
    return this.value;
  }

  /** 읽기가 끝남(성공·실패 모두) — 홈의 [이어 하기]는 이때부터 */
  get ready(): boolean {
    return this.phase !== 'loading';
  }

  get notice(): DraftNotice | null {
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

  /** 읽기가 끝날 때까지(테스트용) */
  whenSettled(): Promise<void> {
    return this.reading;
  }

  /** 지금까지 부른 저장이 끝날 때까지(테스트용). 모으는 중인 저장은 기다리지 않는다 */
  flush(): Promise<void> {
    return this.saving;
  }

  set(next: StoredDraft): void {
    if (next === this.value) return;
    this.value = next;
    this.dirty = true;
    if (this.phase === 'loading') this.changedBeforeLoad = true;
    this.emit();
    if (this.phase === 'readFailed') {
      this.showCannotSave();
      return;
    }
    if (this.phase === 'loaded') this.schedule();
  }

  /** 앱이 뒤로 가거나 페이지를 떠날 때: 모으던 저장을 바로 한다 */
  flushNow(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.phase === 'loaded' && this.dirty) this.enqueue();
    return this.saving;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.enqueue();
    }, this.delayMs);
  }

  private enqueue(): void {
    this.dirty = false;
    this.saving = this.saving.then(() => this.save());
  }

  private async read(): Promise<void> {
    let raw: string | null;
    try {
      raw = await this.storage.getItem(DRAFT_KEY);
    } catch (e) {
      console.warn(`[draft] 만들던 조합을 읽지 못해 이번 실행에는 저장하지 않습니다: ${(e as Error).message}`);
      this.phase = 'readFailed';
      if (this.changedBeforeLoad) this.showCannotSave();
      this.emit();
      return;
    }
    const r = parseDraft(raw);
    if (r.status === 'corrupt' || r.status === 'unknownVersion') {
      console.warn(`[draft] 저장된 만들던 조합을 읽지 못해(${r.status}) 새로 시작합니다. 바꿀 때 원본을 백업합니다`);
      this.backupRaw = raw;
      this.noticeValue = 'restoreFailed';
    }
    // 읽는 동안 사용자가 이미 바꿨으면(새 조합 등) 그 값을 지킨다. 덮어쓰기 전에 파일 원본을 백업(QA 리뷰 중간-1, 2026-11-19)
    if (!this.changedBeforeLoad) this.value = r.stored;
    else if (r.status !== 'empty') this.backupRaw = raw;
    this.phase = 'loaded';
    if (this.dirty) this.schedule();
    this.emit();
  }

  private async save(): Promise<void> {
    if (this.backupRaw !== null) {
      try {
        await this.storage.setItem(DRAFT_BACKUP_KEY, this.backupRaw);
        this.backupRaw = null;
      } catch (e) {
        console.warn(`[draft] 읽지 못한 원본을 백업하지 못해 덮어쓰지 않습니다: ${(e as Error).message}`);
        this.dirty = true;
        this.showCannotSave();
        this.emit();
        return;
      }
    }
    const v = this.value;
    try {
      if (v.draft.notes.length === 0) await this.storage.removeItem(DRAFT_KEY);
      else await this.storage.setItem(DRAFT_KEY, serializeDraft(v));
    } catch (e) {
      console.warn(`[draft] 만들던 조합을 저장하지 못했습니다(이번 실행에는 남음): ${(e as Error).message}`);
      this.dirty = true;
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
