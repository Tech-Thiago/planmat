import numpy as np
import pytest

from planmat_engine.design import coded_to_real, generate_factorial_2k, real_to_coded


def test_conversao_codificado_real():
    assert coded_to_real(-1.0, 1100.0, 1300.0) == 1100.0
    assert coded_to_real(0.0, 1100.0, 1300.0) == 1200.0
    assert coded_to_real(1.0, 1100.0, 1300.0) == 1300.0
    assert real_to_coded(1250.0, 1100.0, 1300.0) == pytest.approx(0.5)


def test_ordem_padrao_yates_2_fatores():
    factors = [
        {"name": "Temperatura de sinterização", "unit": "°C", "low": 1100, "high": 1300},
        {"name": "Tempo de patamar", "unit": "min", "low": 60, "high": 120},
    ]
    design = generate_factorial_2k(factors, replicates=1, center_points=2, randomize=False)

    assert design["total_runs"] == 6
    assert [r["std_order"] for r in design["runs"]] == [1, 2, 3, 4, 5, 6]
    assert [r["run_order"] for r in design["runs"]] == [1, 2, 3, 4, 5, 6]

    coded_pairs = [(r["coded"]["A"], r["coded"]["B"]) for r in design["runs"]]
    assert coded_pairs == [
        (-1.0, -1.0),
        (1.0, -1.0),
        (-1.0, 1.0),
        (1.0, 1.0),
        (0.0, 0.0),
        (0.0, 0.0),
    ]

    # Confere conversão nos pontos centrais
    assert design["runs"][4]["real"] == {"A": 1200.0, "B": 90.0}
    assert design["runs"][4]["point_type"] == "center"


def test_ortogonalidade_fatorial_2_3_com_replicas():
    factors = [
        {"name": "Temperatura", "unit": "°C", "low": 1000, "high": 1200},
        {"name": "Pressão de compactação", "unit": "MPa", "low": 50, "high": 150},
        {"name": "Teor de carga", "unit": "%", "low": 5, "high": 15},
    ]
    design = generate_factorial_2k(factors, replicates=2, center_points=0, randomize=True, seed=42)

    assert design["total_runs"] == 16
    assert design["seed"] == 42

    X = np.array([[r["coded"]["A"], r["coded"]["B"], r["coded"]["C"]] for r in design["runs"]])
    # Em um fatorial 2^k balanceado, X^T X deve ser diagonal com N na diagonal
    XtX = X.T @ X
    np.testing.assert_allclose(XtX, np.eye(3) * 16.0)


def test_reprodutibilidade_seed():
    factors = [
        {"name": "Fator A", "unit": "", "low": 10, "high": 20},
        {"name": "Fator B", "unit": "", "low": 1, "high": 5},
    ]
    d1 = generate_factorial_2k(factors, replicates=2, center_points=3, randomize=True, seed=1234)
    d2 = generate_factorial_2k(factors, replicates=2, center_points=3, randomize=True, seed=1234)

    assert [r["std_order"] for r in d1["runs"]] == [r["std_order"] for r in d2["runs"]]


def test_validacoes_de_entrada():
    with pytest.raises(ValueError):
        generate_factorial_2k([{"name": "Só um", "unit": "", "low": 1, "high": 2}])

    with pytest.raises(ValueError):
        generate_factorial_2k(
            [
                {"name": "A", "unit": "", "low": 100, "high": 100},
                {"name": "B", "unit": "", "low": 1, "high": 2},
            ]
        )