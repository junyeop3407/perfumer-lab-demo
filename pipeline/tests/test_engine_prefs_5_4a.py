"""계산 버전 10 (5-4a, 2026-11-16 담당자 결정). 앱 app/tests/unit/engine.prefs5_4a.test.ts와 같은 경우를 같은 답으로 확인한다.
- 선호 계열은 같은 등급 안에서만 순위를 올린다(등급 순서 매우 비슷 → 비슷 → 참고는 그대로).
- 내 조합에 넣은 불호 노트는 향수 빼기에 쓰지 않는다.
- 선호·불호가 없으면 9와 같다.
"""
from __future__ import annotations

import sys
from pathlib import Path

PIPELINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PIPELINE))
import engine_ref as E  # noqa: E402


def perfume(key, top, rating_count=100, **kw):
    return {"key": key, "brand": key, "name": key, "group": key, "ratingCount": rating_count, "accords": ["a", "b"],
            "top": top, "middle": [], "base": [], **kw}


def catalog(*perfumes):
    # 어코드 a = 계열 f1, b = 계열 f2
    return {
        "accords": [{"key": "a", "family": "f1"}, {"key": "b", "family": "f2"}],
        "families": [{"code": "f1", "wheelOrder": 1}, {"code": "f2", "wheelOrder": 2}],
        "notes": [{"key": k, "family": "f1", "df": 2, "tier": "browse", "profile": [0.5, 0.5]} for k in ("x", "y", "z")],
        "perfumes": list(perfumes),
    }


X_TOP = [E.BlendNote("x", "top", 1.0)]
order = lambda recs: [r["perfumeKey"] for r in recs]  # noqa: E731


def test_계산_버전_10():
    assert E.CALC_VERSION == 10


def test_참고_선호_100퍼센트가_비슷_선호_0퍼센트보다_위로_오지_않는다():
    # sim: 유사도 약 69%(비슷), 선호 계열 비중 0 / ref: 약 59%(참고), 비중 100 — 9였다면 순위 점수로 ref가 위
    eng = E.Engine(catalog(perfume("sim", ["x", "y"], noteWeights={"x": 0.3, "y": 0.7}, accordShares={"a": 0, "b": 100}),
                           perfume("ref", ["x", "y"], noteWeights={"x": 0.1, "y": 0.9}, accordShares={"a": 100, "b": 0})))
    recs = eng.recommend(X_TOP, preferred={"f1"})
    assert [r["grade"] for r in recs] == ["SIMILAR", "REFERENCE"]
    assert order(recs) == ["sim", "ref"]
    assert recs[1]["score"] > recs[0]["score"]  # 순위 점수는 ref가 높지만 등급이 먼저


def test_같은_등급_안에서는_선호가_순위를_올린다():
    eng = E.Engine(catalog(perfume("sim", ["x", "y"], noteWeights={"x": 0.5, "y": 0.5}, accordShares={"a": 0, "b": 100}),
                           perfume("ref", ["x", "y"], noteWeights={"x": 0.4, "y": 0.6}, accordShares={"a": 100, "b": 0})))
    assert order(eng.recommend(X_TOP)) == ["sim", "ref"]
    on = eng.recommend(X_TOP, preferred={"f1"})
    assert [r["grade"] for r in on] == ["SIMILAR", "SIMILAR"]
    assert order(on) == ["ref", "sim"]


def test_같은_등급_같은_점수면_평가_수_많은_순_그다음_key_순():
    same = {"noteWeights": {"x": 1.0}, "accordShares": {"a": 50, "b": 50}}
    eng = E.Engine(catalog(perfume("c", ["x"], 100, **same), perfume("b", ["x"], 500, **same), perfume("a", ["x"], 100, **same)))
    assert order(eng.recommend(X_TOP, preferred={"f1"})) == ["b", "a", "c"]


def test_불호로_빠진_만큼_다음_순위로_채운다():
    ps = [perfume(f"p{i}", ["x", "y"] if i < 3 else ["x"]) for i in range(6)]
    eng = E.Engine(catalog(*ps))
    recs = eng.recommend(X_TOP, disliked={"y"}, k=3)
    assert len(recs) == 3
    assert set(order(recs)) == {"p3", "p4", "p5"}


def test_전부_불호면_0개():
    eng = E.Engine(catalog(perfume("p", ["x", "y"]), perfume("q", ["y"])))
    assert eng.recommend(X_TOP, disliked={"y"}) == []


def test_내_조합에_넣은_불호_노트로는_향수를_빼지_않는다():
    eng = E.Engine(catalog(perfume("p", ["x", "y"]), perfume("q", ["x", "z"])))
    # x는 내 조합에 있고 불호에도 있음 → 빼기에 안 씀. z는 조합에 없는 불호 → q는 빠짐
    assert order(eng.recommend(X_TOP, disliked={"x", "z"})) == ["p"]


def test_선호_불호가_없으면_9와_같다():
    eng = E.Engine(catalog(perfume("sim", ["x", "y"], noteWeights={"x": 0.3, "y": 0.7}),
                           perfume("ref", ["x", "y"], noteWeights={"x": 0.1, "y": 0.9})))
    recs = eng.recommend(X_TOP)
    assert all(r["score"] == r["similarity"] for r in recs)
    assert order(recs) == ["sim", "ref"]
