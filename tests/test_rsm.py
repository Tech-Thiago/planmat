import math
import numpy as np
import pytest

from planmat_engine import (
    analyze_doe,
    coded_to_real,
    default_terms,
    generate_box_behnken,
    generate_ccd,
    optimize_response,
    predict_coded,
    predict_real,
)


def _factors_2():
    return [
        {"code": "A", "name": "Temperatura", "unit": "°C", "low": 140, "high": 180},
        {"code": "B", "name": "Tempo", "unit": "min", "low": 20, "high": 60},
    ]


def _factors_3():
    return [
        *_factors_2(),
        {"code": "C", "name": "Teor de fibra", "unit": "%", "low": 20, "high": 40},
    ]


def _factors_4():
    return [
        *_factors_3(),
        {"code": "D", "name": "Pressão", "unit": "MPa", "low": 10, "high": 30},
    ]


def test_geracao_ccd_rotacionavel_e_centrado_nas_faces():
    ccd_rot2 = generate_ccd(_factors_2(), alpha_type="rotatable", center_points=3, randomize=False)
    assert ccd_rot2["design_type"] == "ccd"
    assert ccd_rot2["alpha_axial"] == pytest.approx(math.sqrt(2.0), rel=1e-9)
    assert ccd_rot2["total_runs"] == 4 + 4 + 3
    types = [r["point_type"] for r in ccd_rot2["runs"]]
    assert types.count("factorial") == 4
    assert types.count("axial") == 4
    assert types.count("center") == 3

    ccd_rot3 = generate_ccd(_factors_3(), alpha_type="rotatable", center_points=2, randomize=False)
    assert ccd_rot3["alpha_axial"] == pytest.approx(8.0 ** 0.25, rel=1e-9)
    assert ccd_rot3["total_runs"] == 8 + 6 + 2

    ccd_fc = generate_ccd(_factors_2(), alpha_type="face_centered", center_points=2, randomize=False)
    assert ccd_fc["alpha_axial"] == pytest.approx(1.0)
    assert ccd_fc["total_runs"] == 4 + 4 + 2


def test_geracao_box_behnken_3_e_4_fatores():
    bb3 = generate_box_behnken(_factors_3(), center_points=3, randomize=False)
    assert bb3["design_type"] == "box_behnken"
    assert bb3["total_runs"] == 15
    assert sum(1 for r in bb3["runs"] if r["point_type"] == "edge") == 12
    assert sum(1 for r in bb3["runs"] if r["point_type"] == "center") == 3

    bb4 = generate_box_behnken(_factors_4(), center_points=3, randomize=False)
    assert bb4["total_runs"] == 27

    with pytest.raises(ValueError, match="Box-Behnken"):
        generate_box_behnken(_factors_2())


def test_ajuste_quadratico_e_otimo_interno_ccd():
    factors = _factors_2()
    design = generate_ccd(factors, alpha_type="rotatable", center_points=3, randomize=False)
    # y = 95 - 4*A^2 - 3*B^2 + 2*A - B + 1.5*A*B
    for run in design["runs"]:
        a = run["coded"]["A"]
        b = run["coded"]["B"]
        run["y"] = 95.0 - 4.0 * a**2 - 3.0 * b**2 + 2.0 * a - b + 1.5 * a * b

    terms = default_terms(["A", "B"], include_quadratic=True)
    res = analyze_doe(design["factors"], design["runs"], response_name="Resistência", terms=terms)

    coefs = res["equations"]["coded_coefs"]
    assert coefs["Intercept"] == pytest.approx(95.0, abs=1e-8)
    assert coefs["A"] == pytest.approx(2.0, abs=1e-8)
    assert coefs["B"] == pytest.approx(-1.0, abs=1e-8)
    assert coefs["A:B"] == pytest.approx(1.5, abs=1e-8)
    assert coefs["A^2"] == pytest.approx(-4.0, abs=1e-8)
    assert coefs["B^2"] == pytest.approx(-3.0, abs=1e-8)
    assert res["model_summary"]["r2"] == pytest.approx(1.0, abs=1e-9)
    assert res["curvature"] is None

    # Máximo analítico interno: d/dA = -8A + 1.5B + 2 = 0; d/dB = -6B + 1.5A - 1 = 0
    # => A = 42/183 ≈ 0.229508, B = -20/183 ≈ -0.109290
    opt = optimize_response(design["factors"], coefs, goal="maximize")
    assert opt["on_boundary"] is False
    assert opt["optimal_coded"]["A"] == pytest.approx(42.0 / 183.0, abs=1e-4)
    assert opt["optimal_coded"]["B"] == pytest.approx(-20.0 / 183.0, abs=1e-4)


def test_equivalencia_codificada_e_real_quadratico():
    factors = _factors_2()
    design = generate_ccd(factors, alpha_type="rotatable", center_points=3, randomize=False)
    rng = np.random.default_rng(12)
    for run in design["runs"]:
        a = run["coded"]["A"]
        b = run["coded"]["B"]
        run["y"] = 95.0 - 4.0 * a**2 - 3.0 * b**2 + 2.0 * a - b + 1.5 * a * b + rng.normal(0, 0.2)

    terms = default_terms(["A", "B"], include_quadratic=True)
    res = analyze_doe(design["factors"], design["runs"], response_name="Resistência", terms=terms)

    coded_coefs = res["equations"]["coded_coefs"]
    real_coefs = res["equations"]["real_coefs"]
    coded_intercept = coded_coefs["Intercept"]
    coded_betas = {k: v for k, v in coded_coefs.items() if k != "Intercept"}

    for _ in range(10):
        pt_coded = {f["code"]: float(rng.uniform(-1.0, 1.0)) for f in design["factors"]}
        pt_real = {
            f["code"]: coded_to_real(pt_coded[f["code"]], f["low"], f["high"])
            for f in design["factors"]
        }
        assert predict_real(real_coefs, pt_real) == pytest.approx(
            predict_coded(coded_intercept, coded_betas, pt_coded),
            abs=1e-9,
        )
