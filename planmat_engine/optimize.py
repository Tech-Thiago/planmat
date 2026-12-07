from __future__ import annotations

from itertools import product
from typing import Any

import numpy as np
from scipy import stats
from scipy.optimize import minimize

from .analysis import _parse_term, default_terms, fit_ols_numpy, predict_coded
from .design import coded_to_real


def optimize_response(
    factors: list[dict[str, Any]],
    coded_coefs: dict[str, float],
    goal: str = "maximize",
    target: float | None = None,
    curvature_significant: bool = False,
    bounds_range: float = 1.0,
) -> dict[str, Any]:
    """
    Encontra a melhor combinação de fatores estritamente dentro da região experimental [-b, +b]^k.
    Usa multi-start (todos os vértices do fatorial + ponto central) com L-BFGS-B.
    """
    b = float(bounds_range)
    if b <= 0.0:
        raise ValueError("bounds_range deve ser estritamente positivo.")
    goal_norm = goal.strip().lower()
    if goal_norm not in {"maximize", "minimize", "target"}:
        raise ValueError("O objetivo deve ser 'maximize', 'minimize' ou 'target'.")
    if goal_norm == "target" and target is None:
        raise ValueError("Informe o valor-alvo (target) quando o objetivo for 'target'.")

    factor_codes = [str(f["code"]).upper() for f in factors]
    k = len(factor_codes)

    intercept = float(coded_coefs.get("Intercept", 0.0))
    betas = {term: float(val) for term, val in coded_coefs.items() if term != "Intercept"}

    def eval_vec(x_vec: np.ndarray) -> float:
        pt = {code: float(val) for code, val in zip(factor_codes, x_vec)}
        return predict_coded(intercept, betas, pt)

    def objective(x_vec: np.ndarray) -> float:
        y_hat = eval_vec(x_vec)
        if goal_norm == "maximize":
            return -y_hat
        if goal_norm == "minimize":
            return y_hat
        return (y_hat - float(target)) ** 2

    bounds = [(-b, b)] * k

    # Pontos iniciais: centro (0,...,0) + todos os 2^k vértices
    starts: list[np.ndarray] = [np.zeros(k, dtype=float)]
    for corner in product((-b, b), repeat=k):
        starts.append(np.array(corner, dtype=float))

    best_x: np.ndarray | None = None
    best_obj = float("inf")

    for x0 in starts:
        res = minimize(objective, x0=x0, method="L-BFGS-B", bounds=bounds)
        cand_x = np.clip(res.x, -b, b)
        cand_obj = objective(cand_x)
        if cand_obj < best_obj:
            best_obj = cand_obj
            best_x = cand_x

    assert best_x is not None
    opt_coded = {code: float(val) for code, val in zip(factor_codes, best_x)}
    opt_real = {
        str(f["code"]).upper(): coded_to_real(
            opt_coded[str(f["code"]).upper()], float(f["low"]), float(f["high"])
        )
        for f in factors
    }
    predicted = eval_vec(best_x)
    on_boundary = bool(any(abs(abs(v) - b) < 1e-3 for v in best_x))

    warnings_pt: list[str] = []
    if curvature_significant:
        warnings_pt.append(
            "Atenção: o teste de curvatura foi significativo. Como o fatorial 2^k não inclui termos quadráticos, o ponto sugerido é uma aproximação linear e pode não corresponder ao ótimo real."
        )
    if on_boundary and goal_norm in {"maximize", "minimize"}:
        warnings_pt.append(
            "A combinação sugerida encostou no limite da faixa experimental testada. Evite extrapolar direto pelo modelo; se quiser melhorar ainda mais a resposta, planeje um novo experimento deslocando a janela nessa direção."
        )

    target_error = abs(predicted - float(target)) if goal_norm == "target" else None
    if goal_norm == "target" and target_error is not None and target_error > 1e-2:
        warnings_pt.append(
            "O valor-alvo informado não foi atingido exatamente dentro da região experimental; o ponto retornado é o mais próximo possível sem extrapolar."
        )

    return {
        "goal": goal_norm,
        "target": float(target) if target is not None else None,
        "optimal_coded": opt_coded,
        "optimal_real": opt_real,
        "predicted_value": float(predicted),
        "target_error": float(target_error) if target_error is not None else None,
        "on_boundary": on_boundary,
        "warnings": warnings_pt,
    }


def generate_surface_grid(
    factors: list[dict[str, Any]],
    coded_coefs: dict[str, float],
    x_factor: str,
    y_factor: str,
    fixed_coded: dict[str, float] | None = None,
    grid_size: int = 25,
    bounds_range: float = 1.0,
) -> dict[str, Any]:
    """
    Gera a grade 2D de predições do modelo para gráficos de superfície 3D e curvas de nível.
    Os demais fatores (se k > 2) ficam fixos em 0 (ponto central) ou nos valores de fixed_coded.
    """
    b = float(bounds_range)
    if b <= 0.0:
        raise ValueError("bounds_range deve ser estritamente positivo.")
    x_code = x_factor.strip().upper()
    y_code = y_factor.strip().upper()
    if x_code == y_code:
        raise ValueError("Os fatores dos eixos X e Y devem ser diferentes.")

    factor_map = {str(f["code"]).upper(): f for f in factors}
    if x_code not in factor_map or y_code not in factor_map:
        raise ValueError("Fator informado para a superfície não existe no experimento.")

    if grid_size < 5 or grid_size > 100:
        raise ValueError("grid_size deve estar entre 5 e 100.")

    intercept = float(coded_coefs.get("Intercept", 0.0))
    betas = {term: float(val) for term, val in coded_coefs.items() if term != "Intercept"}

    base_point = {code: 0.0 for code in factor_map}
    if fixed_coded:
        for code, val in fixed_coded.items():
            c_up = code.strip().upper()
            if c_up in base_point:
                base_point[c_up] = float(np.clip(val, -b, b))

    x_coded_vals = np.linspace(-b, b, grid_size)
    y_coded_vals = np.linspace(-b, b, grid_size)

    fx = factor_map[x_code]
    fy = factor_map[y_code]
    x_real_vals = [coded_to_real(float(v), float(fx["low"]), float(fx["high"])) for v in x_coded_vals]
    y_real_vals = [coded_to_real(float(v), float(fy["low"]), float(fy["high"])) for v in y_coded_vals]

    # No Plotly, z[i][j] corresponde a y[i] e x[j]
    z_matrix: list[list[float]] = []
    for y_c in y_coded_vals:
        row: list[float] = []
        for x_c in x_coded_vals:
            pt = dict(base_point)
            pt[x_code] = float(x_c)
            pt[y_code] = float(y_c)
            row.append(predict_coded(intercept, betas, pt))
        z_matrix.append(row)

    fixed_summary = {
        code: {
            "coded": base_point[code],
            "real": coded_to_real(
                base_point[code], float(factor_map[code]["low"]), float(factor_map[code]["high"])
            ),
        }
        for code in factor_map
        if code not in {x_code, y_code}
    }

    return {
        "x_factor": fx,
        "y_factor": fy,
        "x_coded": x_coded_vals.tolist(),
        "y_coded": y_coded_vals.tolist(),
        "x_real": x_real_vals,
        "y_real": y_real_vals,
        "z": z_matrix,
        "fixed_factors": fixed_summary,
    }


def _individual_desirability(
    y: float,
    goal: str,
    lower: float,
    upper: float,
    target: float | None = None,
    weight: float = 1.0,
) -> float:
    """Calcula a desejabilidade individual de Derringer-Suich (1980) em [0, 1]."""
    w = max(0.05, float(weight))
    if goal == "maximize":
        t_val = float(target) if target is not None else float(upper)
        if y <= lower:
            return 0.0
        if y >= t_val:
            return 1.0
        denom = t_val - lower
        if denom <= 0:
            return 1.0 if y >= t_val else 0.0
        return float(((y - lower) / denom) ** w)

    if goal == "minimize":
        t_val = float(target) if target is not None else float(lower)
        if y >= upper:
            return 0.0
        if y <= t_val:
            return 1.0
        denom = upper - t_val
        if denom <= 0:
            return 1.0 if y <= t_val else 0.0
        return float(((upper - y) / denom) ** w)

    # goal == "target"
    if target is None:
        raise ValueError("Informe o valor-alvo (target) quando o objetivo for 'target'.")
    t_val = float(target)
    if y < lower or y > upper:
        return 0.0
    if y <= t_val:
        denom = t_val - lower
        if denom <= 0:
            return 1.0 if abs(y - t_val) < 1e-12 else 0.0
        return float(((y - lower) / denom) ** w)
    denom = upper - t_val
    if denom <= 0:
        return 1.0 if abs(y - t_val) < 1e-12 else 0.0
    return float(((upper - y) / denom) ** w)


def optimize_multi_response(
    factors: list[dict[str, Any]],
    response_specs: list[dict[str, Any]],
    curvature_any: bool = False,
    bounds_range: float = 1.0,
) -> dict[str, Any]:
    """
    Otimização multi-resposta por desejabilidade composta de Derringer-Suich (1980).
    Busca o máximo de D em [-b, +b]^k via L-BFGS-B com multi-start (centro + 2^k vértices).
    """
    b = float(bounds_range)
    if b <= 0.0:
        raise ValueError("bounds_range deve ser estritamente positivo.")
    if not response_specs:
        raise ValueError("Informe ao menos uma resposta para otimização multi-resposta.")

    factor_codes = [str(f["code"]).upper() for f in factors]
    k = len(factor_codes)

    parsed_specs: list[dict[str, Any]] = []
    for spec in response_specs:
        goal_norm = str(spec.get("goal", "maximize")).strip().lower()
        if goal_norm not in {"maximize", "minimize", "target"}:
            raise ValueError(f"Objetivo inválido para {spec.get('name', 'resposta')}: {goal_norm}")
        lower = float(spec["lower"])
        upper = float(spec["upper"])
        if upper <= lower:
            raise ValueError(f"Limite superior deve ser maior que o inferior em '{spec.get('name', '')}'.")
        target = float(spec["target"]) if spec.get("target") is not None else None
        if goal_norm == "target" and target is None:
            raise ValueError(f"Informe o valor-alvo para '{spec.get('name', '')}'.")
        coefs = spec["coded_coefs"]
        intercept = float(coefs.get("Intercept", 0.0))
        betas = {t: float(v) for t, v in coefs.items() if t != "Intercept"}
        parsed_specs.append({
            "id": str(spec["id"]),
            "name": str(spec["name"]),
            "goal": goal_norm,
            "lower": lower,
            "upper": upper,
            "target": target,
            "weight": float(spec.get("weight", 1.0)),
            "importance": max(0.1, float(spec.get("importance", 1.0))),
            "intercept": intercept,
            "betas": betas,
        })

    sum_imp = sum(s["importance"] for s in parsed_specs)

    def eval_desirability(x_vec: np.ndarray) -> tuple[float, list[dict[str, Any]]]:
        pt = {code: float(val) for code, val in zip(factor_codes, x_vec)}
        details: list[dict[str, Any]] = []
        prod_d = 1.0
        for s in parsed_specs:
            y_hat = predict_coded(s["intercept"], s["betas"], pt)
            d_i = _individual_desirability(
                y_hat, s["goal"], s["lower"], s["upper"], s["target"], s["weight"]
            )
            prod_d *= d_i ** s["importance"]
            details.append({
                "id": s["id"],
                "name": s["name"],
                "predicted": float(y_hat),
                "desirability": float(d_i),
                "goal": s["goal"],
            })
        comp_d = float(prod_d ** (1.0 / sum_imp)) if prod_d > 0.0 else 0.0
        return comp_d, details

    def objective(x_vec: np.ndarray) -> float:
        comp_d, _ = eval_desirability(x_vec)
        return -comp_d

    bounds = [(-b, b)] * k
    starts: list[np.ndarray] = [np.zeros(k, dtype=float)]
    for corner in product((-b, b), repeat=k):
        starts.append(np.array(corner, dtype=float))

    best_x: np.ndarray | None = None
    best_obj = float("inf")

    for x0 in starts:
        res = minimize(objective, x0=x0, method="L-BFGS-B", bounds=bounds)
        cand_x = np.clip(res.x, -b, b)
        cand_obj = objective(cand_x)
        if cand_obj < best_obj:
            best_obj = cand_obj
            best_x = cand_x

    assert best_x is not None
    comp_d, resp_details = eval_desirability(best_x)
    opt_coded = {code: float(val) for code, val in zip(factor_codes, best_x)}
    opt_real = {
        str(f["code"]).upper(): coded_to_real(
            opt_coded[str(f["code"]).upper()], float(f["low"]), float(f["high"])
        )
        for f in factors
    }
    on_boundary = bool(any(abs(abs(v) - b) < 1e-3 for v in best_x))

    warnings_pt: list[str] = []
    if comp_d == 0.0:
        warnings_pt.append(
            "Desejabilidade composta igual a zero: não há região simultânea que satisfaça todos os limites especificados. Afrouxe os limites inferiores/superiores."
        )
    if curvature_any:
        warnings_pt.append(
            "Atenção: ao menos uma resposta apresentou curvatura significativa. O ponto ótimo é uma aproximação linear."
        )
    if on_boundary:
        warnings_pt.append(
            "A solução ótima encostou na fronteira da região experimental [-1, +1]. Evite extrapolar sem novos ensaios."
        )

    return {
        "optimal_coded": opt_coded,
        "optimal_real": opt_real,
        "composite_desirability": float(comp_d),
        "responses": resp_details,
        "on_boundary": on_boundary,
        "warnings": warnings_pt,
    }


def confirm_experiment(
    factors: list[dict[str, Any]],
    runs: list[dict[str, Any]],
    point_coded: dict[str, float],
    observed_values: list[float],
    terms: list[str] | None = None,
    alpha: float = 0.05,
    include_curvature: bool = True,
) -> dict[str, Any]:
    """
    Valida o modelo ajustado por meio de ensaios de confirmação na bancada,
    calculando o Intervalo de Predição (1 - alpha) para a média de m medições.
    """
    if not observed_values:
        raise ValueError("Informe ao menos um valor observado no ensaio de confirmação.")
    obs_arr = np.array([float(v) for v in observed_values], dtype=float)
    if np.any(np.isnan(obs_arr)):
        raise ValueError("Os valores observados contêm entradas inválidas.")
    m = len(obs_arr)

    factor_codes = [str(f["code"]).upper() for f in factors]
    active_terms = list(terms) if terms else default_terms(factor_codes)

    valid_runs = [r for r in runs if r.get("y") is not None and not np.isnan(float(r["y"]))]
    n_obs = len(valid_runs)
    if n_obs < 3:
        raise ValueError("São necessários pelo menos 3 ensaios preenchidos para validar o modelo.")

    coded_rows = [{c: float(r["coded"][c]) for c in factor_codes} for r in valid_runs]
    y_vals = np.array([float(r["y"]) for r in valid_runs], dtype=float)

    is_center = np.array(
        [all(abs(row[c]) < 1e-9 for c in factor_codes) for row in coded_rows],
        dtype=float,
    )
    n_center = int(np.sum(is_center == 1.0))
    n_factorial = int(np.sum(is_center == 0.0))
    has_quadratic = any("^2" in t for t in active_terms)
    has_curvature_term = bool(
        include_curvature and not has_quadratic and n_center >= 1 and n_factorial >= 2
    )

    columns: list[np.ndarray] = [np.ones(n_obs, dtype=float)]
    for term in active_terms:
        parts = _parse_term(term)
        col_vals = np.ones(n_obs, dtype=float)
        for p in parts:
            col_vals *= np.array([row[p] for row in coded_rows], dtype=float)
        columns.append(col_vals)

    if has_curvature_term:
        columns.append(is_center)

    X = np.column_stack(columns)
    fit = fit_ols_numpy(X, y_vals)

    df_resid = int(fit["df_resid"])
    if df_resid <= 0:
        raise ValueError(
            "O modelo está saturado (GL residual = 0); não é possível calcular o intervalo de predição. Remova termos não significativos ou adicione réplicas/pontos centrais."
        )

    pt_norm = {str(k).strip().upper(): float(v) for k, v in point_coded.items()}
    x0_list: list[float] = [1.0]
    for term in active_terms:
        prod = 1.0
        for p in _parse_term(term):
            prod *= pt_norm[p]
        x0_list.append(prod)
    if has_curvature_term:
        x0_list.append(1.0 if all(abs(pt_norm[c]) < 1e-9 for c in factor_codes) else 0.0)

    x0 = np.array(x0_list, dtype=float)
    y_hat = float(np.dot(x0, fit["beta"]))

    cov = fit["cov_beta"]
    var_mean = float(x0 @ cov @ x0.T)
    se_pi = float(np.sqrt(max(0.0, float(fit["mse_resid"]) / m + var_mean)))
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df_resid))

    pi_low = float(y_hat - t_crit * se_pi)
    pi_high = float(y_hat + t_crit * se_pi)

    observed_mean = float(np.mean(obs_arr))
    observed_std = float(np.std(obs_arr, ddof=1)) if m > 1 else 0.0
    confirmed = bool(pi_low <= observed_mean <= pi_high)
    relative_error_pct = (
        float(abs(observed_mean - y_hat) / abs(y_hat) * 100.0)
        if abs(y_hat) > 1e-12
        else 0.0
    )

    if confirmed:
        message = (
            f"Modelo confirmado na bancada: a média observada ({observed_mean:.4f}) está dentro do IP {int((1 - alpha) * 100)}%."
        )
    else:
        message = (
            f"Fora do intervalo de predição: a média observada ({observed_mean:.4f}) divergiu do IP {int((1 - alpha) * 100)}% [{pi_low:.4f}, {pi_high:.4f}]."
        )

    return {
        "predicted": y_hat,
        "observed_mean": observed_mean,
        "observed_std": observed_std,
        "m": m,
        "alpha": float(alpha),
        "pi_low": pi_low,
        "pi_high": pi_high,
        "confirmed": confirmed,
        "relative_error_pct": relative_error_pct,
        "message": message,
    }