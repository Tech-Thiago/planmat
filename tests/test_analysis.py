import numpy as np
import pytest

from planmat_engine.analysis import analyze_factorial_2k, predict_coded, predict_real
from planmat_engine.design import coded_to_real, generate_factorial_2k


def _anova_by_source(result: dict) -> dict[str, dict]:
    return {row["source"]: row for row in result["anova"]}


def test_montgomery_exemplo_6_1_fatorial_2_2_com_replicas():
    """
    Montgomery, Exemplo 6.1 (rendimento de processo químico, 2^2 com r = 3).
    Gabarito analítico:
      SS_A = 208.3333, SS_B = 75.0, SS_AB = 8.3333, SS_E = 31.3333, df_E = 8
      F_A = 53.1915, F_B = 19.1489, F_AB = 2.1277
    """
    factors = [
        {"code": "A", "name": "Concentração do reagente", "unit": "%", "low": 15, "high": 25},
        {"code": "B", "name": "Quantidade de catalisador", "unit": "lb", "low": 1, "high": 2},
    ]
    design = generate_factorial_2k(factors, replicates=3, center_points=0, randomize=False)

    # 3 réplicas na ordem padrão de Yates: (-,-), (+,-), (-,+), (+,+)
    y_by_rep = [
        [28, 36, 18, 31],
        [25, 32, 19, 30],
        [27, 32, 23, 29],
    ]
    y_flat = [val for rep in y_by_rep for val in rep]
    for run, y in zip(design["runs"], y_flat):
        run["y"] = y

    res = analyze_factorial_2k(design["factors"], design["runs"], response_name="Rendimento")
    anova = _anova_by_source(res)

    assert not res["saturated"]
    assert anova["A"]["ss"] == pytest.approx(2500 / 12, rel=1e-6)
    assert anova["B"]["ss"] == pytest.approx(75.0, rel=1e-6)
    assert anova["A:B"]["ss"] == pytest.approx(100 / 12, rel=1e-6)
    assert anova["Erro Residual"]["ss"] == pytest.approx(94 / 3, rel=1e-6)
    assert anova["Erro Residual"]["df"] == 8

    assert anova["A"]["f_value"] == pytest.approx(53.191489, rel=1e-4)
    assert anova["B"]["f_value"] == pytest.approx(19.148936, rel=1e-4)
    assert anova["A:B"]["f_value"] == pytest.approx(2.127660, rel=1e-4)

    assert anova["A"]["significant"] is True
    assert anova["B"]["significant"] is True
    assert anova["A:B"]["significant"] is False
    assert res["model_summary"]["r2"] == pytest.approx(291.666667 / 323.0, rel=1e-5)


def test_montgomery_exemplo_6_6_curvatura_pontos_centrais():
    """
    Montgomery, Exemplo 6.6 (2^2 com 5 pontos centrais).
    Gabarito:
      SS_Curvatura = 0.0027222, SS_Erro = 0.1720 (df=4), F_Curv = 0.0633 (não significativa)
    """
    factors = [
        {"code": "A", "name": "Tempo de reação", "unit": "min", "low": 30, "high": 40},
        {"code": "B", "name": "Temperatura", "unit": "°C", "low": 150, "high": 160},
    ]
    design = generate_factorial_2k(factors, replicates=1, center_points=5, randomize=False)
    y_vals = [39.3, 40.9, 40.0, 41.5, 40.3, 40.5, 40.7, 40.2, 40.6]
    for run, y in zip(design["runs"], y_vals):
        run["y"] = y

    res = analyze_factorial_2k(design["factors"], design["runs"], response_name="Rendimento")
    anova = _anova_by_source(res)

    assert res["curvature"]["tested"] is True
    assert anova["Curvatura"]["ss"] == pytest.approx(0.0245 / 9.0, rel=1e-5)
    assert anova["Erro Residual"]["ss"] == pytest.approx(0.1720, rel=1e-5)
    assert anova["Erro Residual"]["df"] == 4
    assert anova["Curvatura"]["f_value"] == pytest.approx((0.0245 / 9.0) / 0.043, rel=1e-4)
    assert res["curvature"]["significant"] is False


def test_montgomery_exemplo_6_2_fatorial_2_4_sem_replicas_lenth_e_reducao():
    """
    Montgomery, Exemplo 6.2 (taxa de filtração, 2^4 sem réplicas).
    Valida:
      1) Modelo saturado -> ativa método de Lenth e identifica A, C, D, A:C e A:D.
      2) Modelo reduzido -> libera ANOVA completa com df_resid = 10.
    """
    factors = [
        {"code": "A", "name": "Temperatura", "unit": "°C", "low": 100, "high": 150},
        {"code": "B", "name": "Pressão", "unit": "bar", "low": 1, "high": 3},
        {"code": "C", "name": "Concentração", "unit": "%", "low": 2, "high": 6},
        {"code": "D", "name": "Velocidade de agitação", "unit": "rpm", "low": 100, "high": 300},
    ]
    design = generate_factorial_2k(factors, replicates=1, center_points=0, randomize=False)
    y_vals = [45, 71, 48, 65, 68, 60, 80, 65, 43, 100, 45, 104, 75, 86, 70, 96]
    for run, y in zip(design["runs"], y_vals):
        run["y"] = y

    # 1) Modelo saturado (todos os 15 termos)
    res_sat = analyze_factorial_2k(design["factors"], design["runs"], response_name="Taxa de filtração")
    assert res_sat["saturated"] is True
    assert res_sat["pareto"]["metric"] == "lenth_ratio"

    eff_map = {c["term"]: c["effect"] for c in res_sat["coefficients"]}
    assert eff_map["A"] == pytest.approx(21.625, abs=1e-6)
    assert eff_map["C"] == pytest.approx(9.875, abs=1e-6)
    assert eff_map["D"] == pytest.approx(14.625, abs=1e-6)
    assert eff_map["A:C"] == pytest.approx(-18.125, abs=1e-6)
    assert eff_map["A:D"] == pytest.approx(16.625, abs=1e-6)

    sig_terms = {c["term"] for c in res_sat["coefficients"] if c["significant"]}
    assert {"A", "C", "D", "A:C", "A:D"}.issubset(sig_terms)

    # 2) Modelo reduzido com os 5 termos ativos
    res_red = analyze_factorial_2k(
        design["factors"],
        design["runs"],
        response_name="Taxa de filtração",
        terms=["A", "C", "D", "A:C", "A:D"],
    )
    anova = _anova_by_source(res_red)
    assert res_red["saturated"] is False
    assert anova["Erro Residual"]["df"] == 10
    for term in ["A", "C", "D", "A:C", "A:D"]:
        assert anova[term]["significant"] is True


def test_equivalencia_equacao_codificada_e_real():
    """Garante que a predição em unidades reais coincide com a codificada em toda a região experimental."""
    factors = [
        {"code": "A", "name": "Temperatura de sinterização", "unit": "°C", "low": 1100, "high": 1300},
        {"code": "B", "name": "Tempo de patamar", "unit": "min", "low": 60, "high": 120},
        {"code": "C", "name": "Pressão de compactação", "unit": "MPa", "low": 50, "high": 150},
    ]
    design = generate_factorial_2k(factors, replicates=2, center_points=0, randomize=False)
    rng = np.random.default_rng(7)
    for run in design["runs"]:
        xA, xB, xC = run["coded"]["A"], run["coded"]["B"], run["coded"]["C"]
        run["y"] = 85.0 + 4.2 * xA - 1.5 * xB + 2.0 * xC + 1.1 * xA * xB - 0.7 * xA * xB * xC + rng.normal(0, 0.3)

    res = analyze_factorial_2k(design["factors"], design["runs"], response_name="Densidade relativa")
    coded_coefs = res["equations"]["coded_coefs"]
    real_coefs = res["equations"]["real_coefs"]

    coded_intercept = coded_coefs["Intercept"]
    coded_betas = {k: v for k, v in coded_coefs.items() if k != "Intercept"}

    # Testa 10 pontos aleatórios dentro da caixa [-1, +1]^3
    for _ in range(10):
        pt_coded = {f["code"]: float(rng.uniform(-1.0, 1.0)) for f in design["factors"]}
        pt_real = {
            f["code"]: coded_to_real(pt_coded[f["code"]], f["low"], f["high"])
            for f in design["factors"]
        }
        y_coded = predict_coded(coded_intercept, coded_betas, pt_coded)
        y_real = predict_real(real_coefs, pt_real)
        assert y_real == pytest.approx(y_coded, abs=1e-10)


def test_matriz_desbalanceada_ensaio_perdido():
    """Simula um corpo de prova quebrado (y=None) e confirma consistência da ANOVA Tipo III."""
    factors = [
        {"code": "A", "name": "Fator A", "unit": "", "low": 10, "high": 20},
        {"code": "B", "name": "Fator B", "unit": "", "low": 1, "high": 5},
    ]
    design = generate_factorial_2k(factors, replicates=3, center_points=0, randomize=False)
    y_flat = [28, 36, 18, 31, 25, 32, 19, 30, 27, 32, 23, None]
    for run, y in zip(design["runs"], y_flat):
        run["y"] = y

    res = analyze_factorial_2k(design["factors"], design["runs"])
    anova = _anova_by_source(res)

    assert res["n_obs"] == 11
    assert anova["Erro Residual"]["df"] == 7
    # Na ANOVA Tipo III para termos de 1 gl, F deve bater exatamente com t^2
    coef_map = {c["term"]: c for c in res["coefficients"]}
    for term in ["A", "B", "A:B"]:
        assert anova[term]["f_value"] == pytest.approx(coef_map[term]["t_value"] ** 2, rel=1e-6)


def test_press_e_r2_pred_nao_saturado_e_saturado():
    """Valida PRESS e R²_pred via matriz chapéu contra LOO explícito, e None em modelo saturado / h_ii=1."""
    # 1) Modelo não saturado: Montgomery Exemplo 6.1 (2^2 com r = 3)
    factors = [
        {"code": "A", "name": "Concentração do reagente", "unit": "%", "low": 15, "high": 25},
        {"code": "B", "name": "Quantidade de catalisador", "unit": "lb", "low": 1, "high": 2},
    ]
    design = generate_factorial_2k(factors, replicates=3, center_points=0, randomize=False)
    y_flat = [28, 36, 18, 31, 25, 32, 19, 30, 27, 32, 23, 29]
    for run, y in zip(design["runs"], y_flat):
        run["y"] = y

    res = analyze_factorial_2k(design["factors"], design["runs"], response_name="Rendimento")
    assert res["model_summary"]["press"] == pytest.approx(70.5, rel=1e-6)
    assert res["model_summary"]["r2_pred"] == pytest.approx(1.0 - 70.5 / 323.0, rel=1e-6)

    # Cross-check com Leave-One-Out (LOO) explícito
    X_rows = []
    y_vec = np.array(y_flat, dtype=float)
    for run in design["runs"]:
        a, b = run["coded"]["A"], run["coded"]["B"]
        X_rows.append([1.0, a, b, a * b])
    X = np.array(X_rows, dtype=float)
    loo_press = 0.0
    for i in range(len(y_vec)):
        X_train = np.delete(X, i, axis=0)
        y_train = np.delete(y_vec, i)
        beta_loo, _, _, _ = np.linalg.lstsq(X_train, y_train, rcond=None)
        y_hat_i = float(X[i] @ beta_loo)
        loo_press += (float(y_vec[i]) - y_hat_i) ** 2
    assert res["model_summary"]["press"] == pytest.approx(loo_press, rel=1e-9)

    # 2) Modelo saturado: 2^4 sem réplicas (df_resid == 0)
    factors_4 = [
        {"code": "A", "name": "Temperatura", "unit": "°C", "low": 100, "high": 150},
        {"code": "B", "name": "Pressão", "unit": "bar", "low": 1, "high": 3},
        {"code": "C", "name": "Concentração", "unit": "%", "low": 2, "high": 6},
        {"code": "D", "name": "Velocidade", "unit": "rpm", "low": 100, "high": 300},
    ]
    design_sat = generate_factorial_2k(factors_4, replicates=1, center_points=0, randomize=False)
    y_sat = [45, 71, 48, 65, 68, 60, 80, 65, 43, 100, 45, 104, 75, 86, 70, 96]
    for run, y in zip(design_sat["runs"], y_sat):
        run["y"] = y

    res_sat = analyze_factorial_2k(design_sat["factors"], design_sat["runs"])
    assert res_sat["saturated"] is True
    assert res_sat["model_summary"]["press"] is None
    assert res_sat["model_summary"]["r2_pred"] is None

    # 3) Modelo não saturado porém com ponto de alavancagem h_ii == 1 (1 ponto central com Curvatura ativa)
    design_lev = generate_factorial_2k(factors, replicates=2, center_points=1, randomize=False)
    for i, run in enumerate(design_lev["runs"]):
        run["y"] = 20.0 + i
    res_lev = analyze_factorial_2k(design_lev["factors"], design_lev["runs"], include_curvature=True)
    assert res_lev["df_resid"] > 0
    assert res_lev["model_summary"]["press"] is None
    assert res_lev["model_summary"]["r2_pred"] is None


def test_reducao_modelo_included_terms():
    """Verifica redução de modelo via included_terms mantendo o intercepto e recalculando GL e coeficientes."""
    factors = [
        {"code": "A", "name": "Fator A", "unit": "", "low": 10, "high": 20},
        {"code": "B", "name": "Fator B", "unit": "", "low": 1, "high": 5},
    ]
    design = generate_factorial_2k(factors, replicates=3, center_points=0, randomize=False)
    # Matriz levemente desbalanceada (1 ensaio ausente) para que os coeficientes mudem ao remover A:B
    y_flat = [28, 36, 18, 31, 25, 32, 19, 30, 27, 32, 23, None]
    for run, y in zip(design["runs"], y_flat):
        run["y"] = y

    res_full = analyze_factorial_2k(design["factors"], design["runs"])
    res_red = analyze_factorial_2k(
        design["factors"],
        design["runs"],
        included_terms=["Intercept", "A", "B"],
    )

    assert res_red["df_resid"] == res_full["df_resid"] + 1
    assert res_red["active_terms"] == ["A", "B"]
    assert "Intercept" in res_red["equations"]["coded_coefs"]
    assert "A:B" not in res_red["equations"]["coded_coefs"]
    assert [c["term"] for c in res_red["coefficients"]] == ["A", "B"]
    assert all(row["source"] != "A:B" for row in res_red["anova"])

    full_coefs = {c["term"]: c for c in res_full["coefficients"]}
    red_coefs = {c["term"]: c for c in res_red["coefficients"]}
    assert red_coefs["A"]["coef_coded"] != pytest.approx(full_coefs["A"]["coef_coded"], rel=1e-6)
    assert red_coefs["B"]["se_coef"] != pytest.approx(full_coefs["B"]["se_coef"], rel=1e-6)
    assert res_red["model_summary"]["r2"] != pytest.approx(res_full["model_summary"]["r2"], rel=1e-6)
    assert res_red["model_summary"]["press"] is not None
    assert res_red["model_summary"]["r2_pred"] is not None