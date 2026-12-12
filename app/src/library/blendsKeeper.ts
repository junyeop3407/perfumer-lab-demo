/**
 * 보관함 "조합"을 기기에서 읽고 저장한다(화면을 모름 — LibraryContext가 감싼다). 5-6b, 2026-11-19 담당자 OK.
 * 읽기·저장·백업·안내 규칙은 listKeeper.ts(찜과 같이 씀, 2026-11-20). 아래는 그 규칙의 요약.
 * - 읽기: 없음·빈 글자 → 빈 보관함. 깨짐·모르는 버전 → 빈 보관함 + 'restoreFailed' 한 번, 처음 덮어쓰기 전에 원본을 .backup 한 개에
 *   (백업이 실패하면 덮어쓰지 않음). 읽기 자체가 실패 → 이번 실행에는 쓰지 않음(진짜 보관함을 지키려고), 바꿀 때 'cannotSave' 한 번.
 * - 저장은 바뀔 때마다 바로(모으지 않음), 차례대로, 그때의 최신 목록으로. 실패 → 목록은 이번 실행에 남기고 'cannotSave'(실행당 한 번).
 * - 읽기가 끝나기 전에는 저장·바꾸기를 받지 않는다(중복·100개 검사를 건너뛰거나 지운 것이 되살아나지 않게, QA 리뷰). 화면은 ready 전에 버튼을 끈다.
 * - canPersist: 기기에 남길 수 있는지(읽기 실패·저장 실패 뒤 false) — 요약의 "저장했어요" 문구를 바꾼다.
 * - 이 두 키 말고는 읽지도 쓰지도 않는다(만들던 조합 perfumer-lab.v1.draft와 서로 독립).
 */
import type { Draft } from '../blend/blendDraft';
import type { DraftStorage } from '../blend/draftStore';
import {
  BLEND_LIMIT,
  BLENDS_BACKUP_KEY,
  BLENDS_KEY,
  autoName,
  blendFromDraft,
  cleanName,
  findSame,
  nameLength,
  BLEND_NAME_MAX,
  parseBlends,
  serializeBlends,
  type SavedBlend,
} from './blendsStore';
import { ListKeeper } from './listKeeper';

export type { LibraryNotice } from './listKeeper';
export type SaveCheck = { reason: 'limit' | 'loading' } | { reason: 'duplicate'; item: SavedBlend; levelsDiffer: boolean } | null;
export type AddResult = { ok: true; item: SavedBlend } | { ok: false; reason: 'limit' | 'tooLong' | 'loading' } | { ok: false; reason: 'duplicate'; item: SavedBlend; levelsDiffer: boolean };

export class BlendsKeeper extends ListKeeper<SavedBlend> {
  constructor(storage: DraftStorage, now: () => Date = () => new Date()) {
    super(storage, now, { key: BLENDS_KEY, backupKey: BLENDS_BACKUP_KEY, label: '보관함', limit: BLEND_LIMIT, parse: parseBlends, serialize: serializeBlends });
  }

  /** 저장 버튼을 누를 때: 100개 / 같은 조합이면 이름을 묻기 전에 알린다 */
  check(draft: Draft): SaveCheck {
    if (this.loading) return { reason: 'loading' };
    const same = findSame(this.items, draft.notes);
    if (same) return { reason: 'duplicate', ...same };
    if (this.items.length >= BLEND_LIMIT) return { reason: 'limit' };
    return null;
  }

  add(rawName: string, draft: Draft): AddResult {
    const c = this.check(draft);
    if (c) return { ok: false, ...c };
    const cleaned = cleanName(rawName);
    if (nameLength(cleaned) > BLEND_NAME_MAX) return { ok: false, reason: 'tooLong' };
    const item = blendFromDraft(cleaned || autoName(this.items.map((b) => b.name)), draft, this.now());
    this.change([...this.items, item]);
    return { ok: true, item };
  }

  rename(id: string, rawName: string): 'ok' | 'tooLong' | 'empty' | 'loading' {
    if (this.loading) return 'loading';
    const name = cleanName(rawName);
    if (name === '') return 'empty';
    if (nameLength(name) > BLEND_NAME_MAX) return 'tooLong';
    this.change(this.items.map((b) => (b.id === id ? { ...b, name, updatedAt: this.now().toISOString() } : b)));
    return 'ok';
  }

  remove(id: string): void {
    if (this.loading) return;
    if (!this.items.some((b) => b.id === id)) return;
    this.change(this.items.filter((b) => b.id !== id));
  }

  /** 같은 조합인데 강도만 다를 때 [이 강도로 바꾸기] */
  updateLevels(id: string, draft: Draft): void {
    if (this.loading) return;
    this.change(this.items.map((b) => (b.id === id ? { ...b, notes: draft.notes.map((n) => ({ ...n })), updatedAt: this.now().toISOString() } : b)));
  }
}
