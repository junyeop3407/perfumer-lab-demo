/**
 * 취향을 기기에서 읽고, 바꾸고, 저장하는 일을 맡는다(화면을 모름 — PrefsContext가 감싼다). 5-4a 리뷰 중간 1~3, 2026-11-17 담당자 지시.
 * - stored는 파일 그대로다(카탈로그로 거르지 않음). 카탈로그에 없는 노트·계열은 view()에서만 숨긴다
 *   → 샘플↔실제 카탈로그를 오가도 취향이 지워지지 않는다. 개수 제한(불호 200·선호 3)은 파일 기준.
 * - 모르는 버전 파일은 처음 덮어쓰기 전에 원본을 scent.prefs.backup에 한 번 복사한다. 백업이 실패하면 덮어쓰지 않는다.
 * - 읽기가 PREFS_READ_TIMEOUT_MS 안에 끝나지 않으면 빈 취향으로 준비된다. 읽기에 성공하기 전까지는 저장하지 않는다
 *   (진짜 취향 파일을 덮어쓰지 않게). 늦게라도 읽기에 성공하면 그 취향으로 바꾸고, 그 뒤부터 저장한다.
 *   기다리는 동안 바꾼 게 있었으면 notice 'lateLoaded'(바꾼 것은 버림), 없었으면 조용히 (2026-11-17 담당자 결정, 보기 다).
 * - 읽기가 끝내 실패하면(저장소 오류) 취향을 바꿀 때 notice 'cannotSave'를 한 번(닫으면 다시 띄우지 않음).
 * - 저장은 차례대로 한 번에 하나씩, 그때의 최신 값으로 한다.
 */
import { EMPTY_PREFS, forCatalog, parsePrefs, PREFS_STORAGE_KEY, serializePrefs, type Prefs, type PrefsStorage } from './prefsStore';

export const PREFS_BACKUP_KEY = 'scent.prefs.backup';
export const PREFS_READ_TIMEOUT_MS = 3000;

type Phase = 'loading' | 'loaded' | 'timedOut' | 'readFailed';
/** 화면에 띄울 안내: 늦게 읽혀 바꾼 것을 버림 / 저장할 수 없음 */
export type PrefsNotice = 'lateLoaded' | 'cannotSave';

export class PrefsKeeper {
  private phase: Phase = 'loading';
  private file: Prefs = EMPTY_PREFS;
  private canSave = false;
  private backupRaw: string | null = null;
  private saving: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private started = false;
  /** 읽기에 성공하기 전에 사용자가 바꾼 적 있음 */
  private changedBeforeLoad = false;
  private noticeValue: PrefsNotice | null = null;
  private cannotSaveShown = false;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: PrefsStorage, private readonly timeoutMs = PREFS_READ_TIMEOUT_MS) {}

  /** 파일 그대로의 취향(카탈로그로 거르지 않음) */
  get stored(): Prefs {
    return this.file;
  }

  /** 읽기가 끝났거나 시간 제한이 지남 — 추천은 이때부터 보인다 */
  get ready(): boolean {
    return this.phase !== 'loading';
  }

  /** 화면에 띄울 안내(없으면 null) */
  get notice(): PrefsNotice | null {
    return this.noticeValue;
  }

  dismissNotice(): void {
    if (this.noticeValue === null) return;
    this.noticeValue = null;
    this.emit();
  }

  /** 화면·추천 계산용: 지금 카탈로그에 있는 것만 */
  view(noteKeys?: ReadonlySet<string>, familyCodes?: ReadonlySet<string>): Prefs {
    return noteKeys && familyCodes ? forCatalog(this.file, noteKeys, familyCodes) : this.file;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const timer = setTimeout(() => {
      if (this.phase !== 'loading') return;
      console.warn('[prefs] 취향을 제때 읽지 못해 빈 취향으로 보입니다(읽기에 성공하기 전까지 저장하지 않음)');
      this.phase = 'timedOut';
      this.emit();
    }, this.timeoutMs);
    this.reading = this.read().finally(() => clearTimeout(timer));
  }

  /** 읽기가 끝날 때까지(테스트용) */
  whenSettled(): Promise<void> {
    return this.reading;
  }

  /** 지금까지 부른 저장이 모두 끝날 때까지(테스트용) */
  flush(): Promise<void> {
    return this.saving;
  }

  update(f: (p: Prefs) => Prefs): void {
    const next = f(this.file);
    if (next === this.file) return;
    this.file = next;
    if (!this.canSave) {
      this.changedBeforeLoad = true;
      if (this.phase === 'readFailed') this.showCannotSave();
      this.emit();
      console.warn('[prefs] 저장된 취향을 아직 읽지 못해 이번 변경은 저장하지 않습니다(이번 실행에는 적용됨)');
      return;
    }
    this.emit();
    this.saving = this.saving.then(() => this.save());
  }

  private async read(): Promise<void> {
    let raw: string | null;
    try {
      raw = await this.storage.getItem(PREFS_STORAGE_KEY);
    } catch (e) {
      console.warn(`[prefs] 취향을 읽지 못해 빈 취향으로 시작합니다(저장하지 않음): ${(e as Error).message}`);
      this.phase = 'readFailed';
      // 기다리는 동안 바꾼 게 있으면 지금 알린다(없으면 다음에 바꿀 때)
      if (this.changedBeforeLoad) this.showCannotSave();
      this.emit();
      return;
    }
    const r = parsePrefs(raw);
    if (r.status === 'corrupt') console.warn('[prefs] 저장된 취향 파일이 깨져 빈 취향으로 시작합니다');
    if (r.status === 'unknownVersion') {
      console.warn('[prefs] 모르는 버전의 취향 파일 — 빈 취향으로 시작하고, 바꿀 때 원본을 백업한 뒤 덮어씁니다');
      this.backupRaw = raw;
    }
    // 시간 제한 뒤 늦게 읽혀도 진짜 취향으로 바꾼다(그사이 바꾼 것은 저장되지 않았던 값이라 버림)
    this.file = r.prefs;
    if (this.changedBeforeLoad) this.noticeValue = 'lateLoaded';
    this.phase = 'loaded';
    this.canSave = true;
    this.emit();
  }

  private async save(): Promise<void> {
    if (this.backupRaw !== null) {
      try {
        await this.storage.setItem(PREFS_BACKUP_KEY, this.backupRaw);
        this.backupRaw = null;
      } catch (e) {
        console.warn(`[prefs] 모르는 버전 파일을 백업하지 못해 덮어쓰지 않습니다: ${(e as Error).message}`);
        return;
      }
    }
    try {
      await this.storage.setItem(PREFS_STORAGE_KEY, serializePrefs(this.file));
    } catch (e) {
      console.warn(`[prefs] 취향을 저장하지 못했습니다(이번 실행에는 적용됨): ${(e as Error).message}`);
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
