import pytest

from planmat_engine.design import generate_factorial_2k
from planmat_engine.optimize import (
    confirm_experiment,
    generate_surface_grid,
    optimize_multi_response,
    optimize_response,
)


def _sample_factors():
    return [
        {"code": "A", "name": "Temperatura de sinterização", "unit": "°C", "low": 1100, "high": 1300},
        {"code": "B", "name": "Tempo de patamar", "unit": "min", "low": 60, "high": 120},
    ]


def test_otimizacao_maximizar_e_minimizar():
    factors = _sample_factors()
    # y = 80 + 5*A - 3*B + 2*A*B
    # Vértices: (-1,-1)=80, (+1,-1)=86, (-1,+1)=70, (+1,+1)=84
    coded_coefs = {"Intercept": 80.0, "A": 5.0, "B": -3.0, "A:B": 2.0}

    res_max = optimize_response(factors, coded_coefs, goal="maximize")
    assert res_max["optimal_coded"]["A"] == pytest.approx(1.0, abs=1e-4)
    assert res_max["optimal_coded"]["B"] == pytest.approx(-1.0, abs=1e-4)
    assert res_max["optimal_real"]["A"] == pytest.approx(1300.0, abs=1e-2)
    assert res_max["optimal_real"]["B"] == pytest.approx(60.0, abs=1e-2)
    assert res_max["predicted_value"] == pytest.approx(86.0, abs=1e-4)
    assert res_max["on_boundary"] is True

    res_min = optimize_response(factors, coded_coefs, goal="minimize")
    assert res_min["optimal_coded"]["A"] == pytest.approx(-1.0, abs=1e-4)
    assert res_min["optimal_coded"]["B"] == pytest.approx(1.0, abs=1e-4)
    assert res_min["predicted_value"] == pytest.approx(70.0, abs=1e-4)


def test_otimizacao_valor_alvo_interno():
    factors = _sample_factors()
    coded_coefs = {"Intercept": 80.0, "A": 5.0, "B": -3.0}

    res = optimize_response(factors, coded_coefs, goal="target", target=80.0)
    assert res["predicted_value"] == pytest.approx(80.0, abs=1e-4)
    assert res["target_error"] == pytest.approx(0.0, abs=1e-4)


def test_aviso_de_curvatura_na_otimizacao():
    factors = _sample_factors()
    coded_coefs = {"Intercept": 50.0, "A": 4.0, "B": 2.0}

    res = optimize_response(factors, coded_coefs, goal="maximize", curvature_significant=True)
    assert any("curvatura" in w.lower() for w in res["warnings"])


def test_grade_superficie_de_resposta():
    factors = _sample_factors()
    coded_coefs = {"Intercept": 80.0, "A": 5.0, "B": -3.0, "A:B": 2.0}

    grid = generate_surface_grid(factors, coded_coefs, "A", "B", grid_size=11)
    assert len(grid["x_real"]) == 11
    assert len(grid["y_real"]) == 11
    assert len(grid["z"]) == 11
    assert len(grid["z"][0]) == 11

    # Canto inferior esquerdo: x = -1 (1100), y = -1 (60) -> z = 80
    assert grid["x_real"][0] == pytest.approx(1100.0)
    assert grid["y_real"][0] == pytest.approx(60.0)
    assert grid["z"][0][0] == pytest.approx(80.0)

    # Canto inferior direito: x = +1 (1300), y = -1 (60) -> z = 86
    assert grid["z"][0][-1] == pytest.approx(86.0)


def test_otimizacao_multi_resposta_conflitante():
    factors = _sample_factors()
    # y1 cresce com A e B; y2 também cresce com A e B (objetivo oposto: maximizar y1, minimizar y2)
    specs = [
        {
            "id": "r1",
            "name": "Densidade",
            "coded_coefs": {"Intercept": 90.0, "A": 4.0, "B": 2.0},
            "goal": "maximize",
            "lower": 84.0,
            "upper": 96.0,
            "importance": 1.0,
        },
        {
            "id": "r2",
            "name": "Custo",
            "coded_coefs": {"Intercept": 50.0, "A": 8.0, "B": 4.0},
            "goal": "minimize",
            "lower": 38.0,
            "upper": 62.0,
            "importance": 1.0,
        },
    ]

    res = optimize_multi_response(factors, specs)
    assert 0.0 < res["composite_desirability"] <= 1.0
    for code in ("A", "B"):
        assert -1.0 <= res["optimal_coded"][code] <= 1.0
    assert len(res["responses"]) == 2


def test_confirmacao_dentro_do_ip95():
    factors = _sample_factors()
    design = generate_factorial_2k(factors, replicates=2, center_points=0, randomize=False)
    # y = 80 + 5*A - 3*B com pequeno ruído
    y_map = {1: 77.8, 2: 88.1, 3: 72.2, 4: 82.0, 5: 78.2, 6: 87.9, 7: 71.9, 8: 82.1}
    for run in design["runs"]:
        run["y"] = y_map[run["std_order"]]

    # No ponto (+1, -1), y_hat ~ 88.0
    res = confirm_experiment(
        factors,
        design["runs"],
        point_coded={"A": 1.0, "B": -1.0},
        observed_values=[87.9, 88.1, 88.0],
        terms=["A", "B"],
    )
    assert res["confirmed"] is True
    assert res["pi_low"] <= res["observed_mean"] <= res["pi_high"]


def test_confirmacao_fora_do_ip95():
    factors = _sample_factors()
    design = generate_factorial_2k(factors, replicates=2, center_points=0, randomize=False)
    y_map = {1: 77.8, 2: 88.1, 3: 72.2, 4: 82.0, 5: 78.2, 6: 87.9, 7: 71.9, 8: 82.1}
    for run in design["runs"]:
        run["y"] = y_map[run["std_order"]]

    res = confirm_experiment(
        factors,
        design["runs"],
        point_coded={"A": 1.0, "B": -1.0},
        observed_values=[95.0, 95.5, 95.2],
        terms=["A", "B"],
    )
    assert res["confirmed"] is False