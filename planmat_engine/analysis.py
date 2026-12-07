from __future__ import annotations

from itertools import combinations
from typing import Any

import numpy as np
from scipy import stats


def fit_ols_numpy(X: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    """Ajusta OLS via NumPy (lstsq + pinv) sem dependência de pandas/statsmodels."""
    n_obs, n_params = X.shape
    df_resid = n_obs - n_params

    beta, _, _, _ = np.linalg.lstsq(X, y, rcond=None)
    fitted = X @ beta
    resid = y - fitted

    ss_resid = float(np.sum(resid ** 2))
    ss_total = float(np.sum((y - np.mean(y)) ** 2))
    r2 = float(1.0 - ss_resid / ss_total) if ss_total > 0 else 1.0

    XtX_inv = np.linalg.pinv(X.T @ X)

    h_diag = np.sum((X @ XtX_inv) * X, axis=1)
    denom = 1.0 - h_diag
    if df_resid > 0 and not np.any(denom <= 1e-12):
        e_pred = resid / denom
        press: float | None = float(np.sum(e_pred ** 2))
        r2_pred: float | None = float(1.0 - press / ss_total) if ss_total > 0 else 1.0
    else:
        press = None
        r2_pred = None

    if df_resid > 0:
        mse_resid = ss_resid / df_resid
        cov_beta = mse_resid * XtX_inv
        se = np.sqrt(np.maximum(0.0, np.diag(cov_beta)))
        r2_adj = float(1.0 - (1.0 - r2) * (n_obs - 1) / df_resid) if n_obs > 1 else None
    else:
        mse_resid = 0.0
        cov_beta = np.full((n_params, n_params), np.nan, dtype=float)
        se = np.full(n_params, np.nan, dtype=float)
        r2_adj = None

    return {
        "beta": beta,
        "fitted": fitted,
        "resid": resid,
        "ss_resid": ss_resid,
        "ss_total": ss_total,
        "df_resid": df_resid,
        "mse_resid": mse_resid,
        "XtX_inv": XtX_inv,
        "cov_beta": cov_beta,
        "se": se,
        "r2": r2,
        "r2_adj": r2_adj,
        "press": press,
        "r2_pred": r2_pred,
    }


def default_terms(
    factor_codes: list[str],
    max_order: int | None = None,
    include_quadratic: bool = False,
) -> list[str]:
    """Gera termos do modelo (efeitos principais, interações e, opcionalmente, quadráticos)."""
    k = len(factor_codes)
    if include_quadratic and max_order is None:
        limit = min(k, 2)
    else:
        limit = k if max_order is None else min(k, max_order)

    terms: list[str] = []
    for order in range(1, limit + 1):
        for comb in combinations(factor_codes, order):
            terms.append(":".join(comb))
    if include_quadratic:
        for code in factor_codes:
            terms.append(f"{code}^2")
    return terms


def _term_to_col(term: str) -> str:
    return "T_" + term.replace(":", "_").replace("^", "_pow_")


def _parse_term(term: str) -> tuple[str, ...]:
    parts: list[str] = []
    for raw in term.split(":"):
        token = raw.strip().upper()
        if not token:
            continue
        if "^2" in token:
            base = token.split("^", 1)[0].strip()
            parts.extend((base, base))
        else:
            parts.append(token)
    return tuple(parts)


def _canonical_term_key(chosen: list[str]) -> str:
    if not chosen:
        return "Intercept"
    if len(chosen) == 2 and chosen[0] == chosen[1]:
        return f"{chosen[0]}^2"
    return ":".join(chosen)


def _coded_to_real_coefficients(
    coded_intercept: float,
    coded_betas: dict[str, float],
    factors: list[dict[str, Any]],
) -> dict[str, float]:
    """
    Converte os coeficientes do modelo codificado (x em [-1, +1]) para unidades reais.
    Usa a substituição exata x_i = a_i * X_i + b_i, onde a_i = 1 / half_range e b_i = -center / half_range.
    Suporta termos lineares, interações e quadráticos (x_i^2).
    """
    linear_map: dict[str, tuple[float, float]] = {}
    for f in factors:
        low = float(f["low"])
        high = float(f["high"])
        center = (high + low) / 2.0
        half_range = (high - low) / 2.0
        code = str(f["code"]).upper()
        linear_map[code] = (1.0 / half_range, -center / half_range)

    real_coefs: dict[str, float] = {"Intercept": float(coded_intercept)}

    for term, beta in coded_betas.items():
        parts = _parse_term(term)
        m = len(parts)
        for r in range(m + 1):
            for idx_subset in combinations(range(m), r):
                subset_set = set(idx_subset)
                val = float(beta)
                chosen: list[str] = []
                for idx, p in enumerate(parts):
                    a_p, b_p = linear_map[p]
                    if idx in subset_set:
                        val *= a_p
                        chosen.append(p)
                    else:
                        val *= b_p

                key = _canonical_term_key(chosen)
                real_coefs[key] = real_coefs.get(key, 0.0) + val

    return real_coefs


def predict_coded(
    coded_intercept: float,
    coded_betas: dict[str, float],
    point_coded: dict[str, float],
) -> float:
    """Avalia o modelo ajustado em um ponto em coordenadas codificadas."""
    total = float(coded_intercept)
    for term, beta in coded_betas.items():
        prod = 1.0
        for p in _parse_term(term):
            prod *= float(point_coded[p])
        total += float(beta) * prod
    return float(total)


def predict_real(
    real_coefs: dict[str, float],
    point_real: dict[str, float],
) -> float:
    """Avalia o modelo ajustado em um ponto em unidades reais."""
    total = float(real_coefs.get("Intercept", 0.0))
    for term, coef in real_coefs.items():
        if term == "Intercept":
            continue
        prod = 1.0
        for p in _parse_term(term):
            prod *= float(point_real[p])
        total += float(coef) * prod
    return float(total)


def _compute_lenth(effects: dict[str, float], alpha: float) -> dict[str, Any]:
    """
    Calcula o Pseudo-Erro Padrão (PSE), Margem de Erro (ME) e Margem de Erro Simultânea (SME)
    pelo método de Lenth para fatoriais sem réplicas (modelos saturados).
    """
    abs_effects = np.array([abs(v) for v in effects.values()], dtype=float)
    m = len(abs_effects)
    if m == 0:
        return {"pse": None, "me": None, "sme": None, "df": 0.0}

    s0 = 1.5 * float(np.median(abs_effects))
    trimmed = abs_effects[abs_effects < 2.5 * s0]
    pse = 1.5 * float(np.median(trimmed)) if len(trimmed) > 0 else s0

    df_lenth = m / 3.0
    t_me = float(stats.t.ppf(1.0 - alpha / 2.0, df_lenth))
    # Quantil simultâneo padrão (Minitab / Lenth 1989)
    gamma_upper = (1.0 + (1.0 - alpha) ** (1.0 / m)) / 2.0
    t_sme = float(stats.t.ppf(gamma_upper, df_lenth))

    return {
        "s0": float(s0),
        "pse": float(pse),
        "df": float(df_lenth),
        "me": float(t_me * pse),
        "sme": float(t_sme * pse),
        "t_me": float(t_me),
        "t_sme": float(t_sme),
    }


def _compute_pure_error(
    coded_rows: list[dict[str, float]],
    y_values: np.ndarray,
    factor_codes: list[str],
) -> tuple[float, int]:
    """Calcula a soma de quadrados e os graus de liberdade do erro puro a partir de réplicas exatas."""
    groups: dict[tuple[float, ...], list[float]] = {}
    for row, y_val in zip(coded_rows, y_values):
        key = tuple(round(float(row[c]), 8) for c in factor_codes)
        groups.setdefault(key, []).append(float(y_val))

    ss_pe = 0.0
    df_pe = 0
    for vals in groups.values():
        if len(vals) > 1:
            arr = np.array(vals, dtype=float)
            ss_pe += float(np.sum((arr - np.mean(arr)) ** 2))
            df_pe += len(vals) - 1

    return ss_pe, df_pe


def _format_equation(coefs: dict[str, float], response_name: str, decimals: int = 4) -> str:
    """Monta a string da equação do modelo em padrão brasileiro (vírgula decimal)."""
    def fmt_num(val: float) -> str:
        return f"{val:.{decimals}f}".replace(".", ",")

    parts = [fmt_num(coefs.get("Intercept", 0.0))]
    for term, val in coefs.items():
        if term == "Intercept":
            continue
        sign = "+" if val >= 0 else "-"
        label = term.replace(":", "·").replace("^2", "²")
        parts.append(f"{sign} {fmt_num(abs(val))}·{label}")

    return f"{response_name} = " + " ".join(parts)


def _normalize_active_terms(
    raw_terms: list[str],
    factor_codes: list[str],
) -> list[str]:
    """Normaliza termos do modelo, remove duplicatas e intercepto explícito, e valida fatores."""
    allowed = set(factor_codes)
    seen: set[str] = set()
    normalized: list[str] = []

    for raw in raw_terms:
        cleaned = str(raw).strip().replace("*", ":").replace("·", ":").replace("²", "^2")
        if not cleaned:
            continue
        if cleaned.lower() in {"intercept", "intercepto"}:
            continue
        parts = _parse_term(cleaned)
        if not parts:
            continue
        for p in parts:
            if p not in allowed:
                raise ValueError(f"Termo inválido '{raw}': fator '{p}' não existe no experimento.")
        canonical = _canonical_term_key(list(parts))
        if canonical not in seen:
            seen.add(canonical)
            normalized.append(canonical)

    return normalized


def analyze_factorial_2k(
    factors: list[dict[str, Any]],
    runs: list[dict[str, Any]],
    response_name: str = "Resposta",
    terms: list[str] | None = None,
    alpha: float = 0.05,
    include_curvature: bool = True,
    included_terms: list[str] | None = None,
) -> dict[str, Any]:
    """
    Executa a análise estatística completa de um fatorial 2^k (com ou sem réplicas/pontos centrais).
    Aceita valores ausentes (y=None), aplicando Somas de Quadrados Tipo III via statsmodels.
    """
    if not (0.0 < alpha < 0.5):
        raise ValueError("O nível de significância (alfa) deve estar entre 0 e 0,5.")

    factor_codes = [str(f["code"]).upper() for f in factors]
    source_terms = (
        list(included_terms)
        if included_terms is not None
        else (list(terms) if terms is not None else default_terms(factor_codes))
    )
    active_terms = _normalize_active_terms(source_terms, factor_codes)
    if not active_terms:
        raise ValueError("Selecione pelo menos um termo para ajustar o modelo.")

    # Filtra ensaios com resposta válida
    valid_runs = [r for r in runs if r.get("y") is not None and not np.isnan(float(r["y"]))]
    n_obs = len(valid_runs)
    if n_obs < 3:
        raise ValueError("São necessários pelo menos 3 ensaios preenchidos para analisar o experimento.")

    coded_rows = [
        {c: float(r["coded"][c]) for c in factor_codes}
        for r in valid_runs
    ]
    y_vals = np.array([float(r["y"]) for r in valid_runs], dtype=float)

    # Identifica pontos centrais (todos os fatores codificados iguais a 0)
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

    # Monta matriz de planejamento X diretamente em NumPy
    columns: list[np.ndarray] = [np.ones(n_obs, dtype=float)]
    col_index: dict[str, int] = {"Intercept": 0}
    for term in active_terms:
        parts = _parse_term(term)
        col_vals = np.ones(n_obs, dtype=float)
        for p in parts:
            col_vals *= np.array([row[p] for row in coded_rows], dtype=float)
        col_index[term] = len(columns)
        columns.append(col_vals)

    if has_curvature_term:
        col_index["Curvatura"] = len(columns)
        columns.append(is_center)

    n_params = len(columns)
    if n_params > n_obs:
        raise ValueError(
            f"O modelo tem {n_params} parâmetros para apenas {n_obs} ensaios preenchidos. "
            "Remova interações de alta ordem ou preencha mais respostas."
        )

    X = np.column_stack(columns)
    fit = fit_ols_numpy(X, y_vals)

    df_resid = int(fit["df_resid"])
    saturated = df_resid == 0
    beta = fit["beta"]
    XtX_inv = fit["XtX_inv"]
    mse_resid = float(fit["mse_resid"])
    ss_resid = float(fit["ss_resid"])
    ss_total = float(fit["ss_total"])
    se_arr = fit["se"]

    # Coeficientes codificados e efeitos (efeito = 2 * beta nos termos fatoriais)
    coded_intercept = float(beta[0])
    coded_betas = {t: float(beta[col_index[t]]) for t in active_terms}
    effects = {t: float(2.0 * coded_betas[t]) for t in active_terms}

    real_coefs = _coded_to_real_coefficients(coded_intercept, coded_betas, factors)

    # Lenth (sempre útil como referência, obrigatório quando saturado)
    lenth_info = _compute_lenth(effects, alpha)

    def _term_stats(idx: int) -> tuple[float, float, float, float, float]:
        b_j = float(beta[idx])
        inv_jj = float(XtX_inv[idx, idx])
        ss_j = float((b_j ** 2) / inv_jj) if inv_jj > 1e-15 else 0.0
        if mse_resid > 1e-24:
            se_j = float(se_arr[idx])
            t_j = float(b_j / se_j) if se_j > 0 else 0.0
            f_j = float(ss_j / mse_resid)
            p_j = float(stats.f.sf(f_j, 1, df_resid))
        else:
            se_j = 0.0
            if ss_j > 1e-12:
                t_j = 1e6 if b_j >= 0 else -1e6
                f_j = 1e12
                p_j = 0.0
            else:
                t_j = 0.0
                f_j = 0.0
                p_j = 1.0
        return ss_j, se_j, t_j, f_j, p_j

    if not saturated:
        _, int_se, int_t, _, int_p = _term_stats(0)
        intercept_info = {
            "coef_coded": coded_intercept,
            "se_coef": int_se,
            "t_value": int_t,
            "p_value": int_p,
        }
    else:
        intercept_info = {
            "coef_coded": coded_intercept,
            "se_coef": None,
            "t_value": None,
            "p_value": None,
        }

    # Tabela de coeficientes e Pareto
    coefficients_table: list[dict[str, Any]] = []
    pareto_items: list[dict[str, Any]] = []

    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df_resid)) if not saturated else lenth_info["t_me"]

    term_stats_map: dict[str, tuple[float, float, float, float, float]] = {}
    for term in active_terms:
        idx = col_index[term]
        coef = float(beta[idx])
        eff = effects[term]
        if not saturated:
            ss_j, se, t_val, f_j, p_val = _term_stats(idx)
            term_stats_map[term] = (ss_j, se, t_val, f_j, p_val)
            sig = bool(p_val < alpha)
            pareto_val = abs(t_val)
        else:
            se = None
            t_val = None
            p_val = None
            pse = lenth_info["pse"]
            pareto_val = abs(eff) / pse if (pse and pse > 0) else abs(eff)
            sig = bool(lenth_info["me"] is not None and abs(eff) > lenth_info["me"])

        coefficients_table.append(
            {
                "term": term,
                "effect": eff,
                "coef_coded": coef,
                "se_coef": se,
                "t_value": t_val,
                "p_value": p_val,
                "significant": sig,
            }
        )
        pareto_items.append(
            {
                "term": term,
                "value": float(pareto_val),
                "effect": eff,
                "significant": sig,
            }
        )

    pareto_items.sort(key=lambda item: item["value"], reverse=True)

    # Tabela ANOVA Tipo III (quando há graus de liberdade para o erro)
    anova_rows: list[dict[str, Any]] = []
    curvature_result: dict[str, Any] | None = None
    lack_of_fit_result: dict[str, Any] | None = None

    df_total = n_obs - 1

    if not saturated:
        for term in active_terms:
            ss, _, _, f_val, p_val = term_stats_map[term]
            anova_rows.append(
                {
                    "source": term,
                    "ss": ss,
                    "df": 1,
                    "ms": ss,
                    "f_value": f_val,
                    "p_value": p_val,
                    "significant": bool(p_val < alpha),
                }
            )

        if has_curvature_term and "Curvatura" in col_index:
            ss_c, _, _, f_c, p_c = _term_stats(col_index["Curvatura"])
            sig_c = bool(p_c < alpha)

            anova_rows.append(
                {
                    "source": "Curvatura",
                    "ss": ss_c,
                    "df": 1,
                    "ms": ss_c,
                    "f_value": f_c,
                    "p_value": p_c,
                    "significant": sig_c,
                }
            )
            curvature_result = {
                "tested": True,
                "mean_factorial": float(np.mean(y_vals[is_center == 0.0])),
                "mean_center": float(np.mean(y_vals[is_center == 1.0])),
                "ss": ss_c,
                "f_value": f_c,
                "p_value": p_c,
                "significant": sig_c,
            }

        anova_rows.append(
            {
                "source": "Erro Residual",
                "ss": ss_resid,
                "df": df_resid,
                "ms": mse_resid,
                "f_value": None,
                "p_value": None,
                "significant": None,
            }
        )

        # Partição do Erro Residual em Falta de Ajuste + Erro Puro
        ss_pe, df_pe = _compute_pure_error(coded_rows, y_vals, factor_codes)
        df_lof = df_resid - df_pe
        ss_lof = max(0.0, ss_resid - ss_pe)

        if df_pe > 0 and df_lof > 0:
            ms_pe = ss_pe / df_pe
            ms_lof = ss_lof / df_lof
            if ms_pe > 0:
                f_lof = ms_lof / ms_pe
                p_lof = float(stats.f.sf(f_lof, df_lof, df_pe))
            else:
                f_lof = None
                p_lof = None

            lack_of_fit_result = {
                "ss_lof": ss_lof,
                "df_lof": df_lof,
                "ms_lof": ms_lof,
                "ss_pure_error": ss_pe,
                "df_pure_error": df_pe,
                "ms_pure_error": ms_pe,
                "f_value": f_lof,
                "p_value": p_lof,
                "significant": bool(p_lof < alpha) if p_lof is not None else None,
            }

            anova_rows.append(
                {
                    "source": "  Falta de Ajuste",
                    "ss": ss_lof,
                    "df": df_lof,
                    "ms": ms_lof,
                    "f_value": f_lof,
                    "p_value": p_lof,
                    "significant": bool(p_lof < alpha) if p_lof is not None else None,
                }
            )
            anova_rows.append(
                {
                    "source": "  Erro Puro",
                    "ss": ss_pe,
                    "df": df_pe,
                    "ms": ms_pe,
                    "f_value": None,
                    "p_value": None,
                    "significant": None,
                }
            )

        anova_rows.append(
            {
                "source": "Total",
                "ss": ss_total,
                "df": df_total,
                "ms": None,
                "f_value": None,
                "p_value": None,
                "significant": None,
            }
        )

    # Diagnóstico de resíduos
    residuals = fit["resid"]
    fitted = fit["fitted"]
    if not saturated and len(residuals) >= 3 and np.std(residuals) > 1e-12:
        shapiro_stat, shapiro_p = stats.shapiro(residuals)
        normality = {
            "test": "Shapiro-Wilk",
            "statistic": float(shapiro_stat),
            "p_value": float(shapiro_p),
            "normal": bool(shapiro_p >= alpha),
        }
        std_resid = (residuals / np.sqrt(mse_resid)).tolist() if mse_resid > 0 else [0.0] * n_obs
    else:
        normality = None
        std_resid = [0.0] * n_obs

    # Médias para gráficos de efeitos principais e interações (somente pontos fatoriais)
    fac_mask = is_center == 0.0
    fac_rows = [row for row, m in zip(coded_rows, fac_mask) if m]
    fac_y = y_vals[fac_mask]

    main_effects_plot: dict[str, dict[str, float]] = {}
    for c in factor_codes:
        low_vals = [y for row, y in zip(fac_rows, fac_y) if row[c] < 0]
        high_vals = [y for row, y in zip(fac_rows, fac_y) if row[c] > 0]
        main_effects_plot[c] = {
            "low_mean": float(np.mean(low_vals)) if low_vals else float("nan"),
            "high_mean": float(np.mean(high_vals)) if high_vals else float("nan"),
        }

    interactions_plot: dict[str, dict[str, float]] = {}
    for c1, c2 in combinations(factor_codes, 2):
        key = f"{c1}:{c2}"
        cells = {
            "-1,-1": [y for row, y in zip(fac_rows, fac_y) if row[c1] < 0 and row[c2] < 0],
            "+1,-1": [y for row, y in zip(fac_rows, fac_y) if row[c1] > 0 and row[c2] < 0],
            "-1,+1": [y for row, y in zip(fac_rows, fac_y) if row[c1] < 0 and row[c2] > 0],
            "+1,+1": [y for row, y in zip(fac_rows, fac_y) if row[c1] > 0 and row[c2] > 0],
        }
        interactions_plot[key] = {
            k: (float(np.mean(v)) if v else float("nan")) for k, v in cells.items()
        }

    # Mensagens práticas em português para a interface
    warnings_pt: list[str] = []
    if saturated:
        warnings_pt.append(
            "Modelo saturado (0 graus de liberdade para o erro). O gráfico de Pareto usa o método de Lenth (PSE) como referência; remova interações de alta ordem para liberar a tabela ANOVA."
        )
    if curvature_result and curvature_result["significant"]:
        warnings_pt.append(
            f"Curvatura significativa detectada (p = {curvature_result['p_value']:.4f}). O comportamento da resposta deixou de ser linear na região testada; considere um delineamento de superfície de resposta (CCD ou Box-Behnken)."
        )
    if normality and not normality["normal"]:
        warnings_pt.append(
            f"O teste de Shapiro-Wilk indicou desvio de normalidade nos resíduos (p = {normality['p_value']:.4f}). Verifique se há algum ensaio atípico (outlier) antes de confiar nos p-valores."
        )

    coded_eq_dict = {"Intercept": coded_intercept, **coded_betas}

    return {
        "response_name": response_name,
        "alpha": alpha,
        "n_obs": n_obs,
        "n_factorial": n_factorial,
        "n_center": n_center,
        "saturated": saturated,
        "df_resid": df_resid,
        "active_terms": active_terms,
        "model_summary": {
            "r2": float(fit["r2"]),
            "r2_adj": float(fit["r2_adj"]) if fit["r2_adj"] is not None else None,
            "r2_pred": float(fit["r2_pred"]) if fit["r2_pred"] is not None else None,
            "press": float(fit["press"]) if fit["press"] is not None else None,
            "s": float(np.sqrt(mse_resid)) if not saturated else None,
        },
        "intercept": intercept_info,
        "equations": {
            "coded_coefs": coded_eq_dict,
            "real_coefs": real_coefs,
            "coded_str": _format_equation(coded_eq_dict, response_name),
            "real_str": _format_equation(real_coefs, response_name),
        },
        "coefficients": coefficients_table,
        "anova": anova_rows,
        "curvature": curvature_result,
        "lack_of_fit": lack_of_fit_result,
        "lenth": lenth_info,
        "pareto": {
            "metric": "t_standardized" if not saturated else "lenth_ratio",
            "threshold": float(t_crit) if t_crit is not None else None,
            "items": pareto_items,
        },
        "residuals": {
            "fitted": fitted.tolist(),
            "raw": residuals.tolist(),
            "standardized": std_resid,
            "run_orders": [r.get("run_order", i + 1) for i, r in enumerate(valid_runs)],
            "normality": normality,
        },
        "plots_data": {
            "main_effects": main_effects_plot,
            "interactions": interactions_plot,
        },
        "warnings": warnings_pt,
    }


analyze_doe = analyze_factorial_2k