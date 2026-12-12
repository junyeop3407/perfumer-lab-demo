/**
 * 추천 엔진 숫자 (docs/design.md 8-8절). Python pipeline/engine_ref.py 와 같은 값이어야 한다.
 * 바꿀 때는 Python·TypeScript·골든 파일(tests/golden)을 함께 바꾸고 ENGINE_VERSION을 올린다.
 */
export const EngineParams = {
  // 2026-10-31 v3: 프로필 특징 강조(PPMI, 파이프라인), 강 1.5 → 2.0, 등급 0.85/0.75 → 0.87/0.79
  // 2026-10-31 v4: 어코드 0.45 → 0.35, 노트 0.45 → 0.55 (재현 15 → 17/20, docs/engine_weights.md). 강 값·등급은 담당자 결정 대기
  // 2026-10-31 v5: 노트 프로필을 "함께 든 노트의 몫 빼기"로(파이프라인), 원본 복사 오류 제외. 엔진 숫자는 v4와 같음
  // 2026-10-31 v6: 강 2.0 → 3.0 (어코드 쪽에만, 담당자 결정)
  // 2026-11-02 v7: 어코드·노트 강도(카탈로그), 일치도 × 강도 몫, 선호를 뺀 등급 (docs/engine_v2_trial.md, 담당자 결정)
  /** 카탈로그 버전: 카탈로그 파일의 engineVersion과 같아야 연다(다르면 거부). 계산만 바뀌면 올리지 않는다(2026-11-13 담당자 결정) */
  ENGINE_VERSION: 8,
  /** 계산 버전(카탈로그와 따로). 9: ㉮ 노트 일치는 가장 무거운 NOTE_FULL_COUNT개까지 다 맞으면 만점(docs/engine_always_reference_compare.md). Python engine_ref.CALC_VERSION과 같게 */
  // 10(2026-11-16 담당자): 선호 계열은 같은 등급 안에서만 순위를 올림 · 내 조합에 넣은 불호 노트는 향수 빼기에서 제외. 선호·불호가 없으면 9와 같음
  CALC_VERSION: 10,
  NOTE_FULL_COUNT: 4,

  // 2026-10-30 담당자 결정: 기획 60/30/10 → 45/45/10 (재현 9/20 → 15/20). 2026-10-31 v4: 35/55/10
  W_ACCORD: 0.35,
  W_NOTE: 0.55,
  W_PREF: 0.1,

  C_SAME_LAYER: 1.0,
  C_OTHER_LAYER: 0.5,
  C_SAME_FAMILY: 0.3,

  /** 일치도 × (STRENGTH_BASE + (1 - STRENGTH_BASE) × √(고른 노트의 강도 몫 합)) */
  STRENGTH_BASE: 0.3,

  /** 층 가중 (1차는 모두 1.0) */
  LAYER_WEIGHT: { top: 1.0, middle: 1.0, base: 1.0 },

  BRAND_CAP: 2,
  /** 2026-11-05 v8 확정: 무작위 조합 Top 10 유사도의 상위 10%·40% (docs/engine_grade_v8_rules.md, docs/engine_grade_v8.md) */
  GRADE_VERY_SIMILAR: 0.763,
  GRADE_SIMILAR: 0.647,
  /** 정렬은 round(score × 1e9) 로 (차이 1e-9 이하는 같은 점수) */
  SCORE_QUANTUM: 1e9,
  RANK_WEIGHTS: [5, 4, 3, 2, 1],
  MAX_PER_LAYER: 3,
  /** 약 · 중 · 강 */
  INTENSITIES: { weak: 0.5, medium: 1.0, strong: 3.0 },
  DOMINANT_SHARE: 0.6,
  FAR_FAMILY_DISTANCE: 4,
} as const;
