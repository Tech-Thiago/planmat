from __future__ import annotations

from itertools import combinations
from typing import Any
import numpy as np

FACTOR_CODES = ("A", "B", "C", "D")


def coded_to_real(x_coded: float, low: float, high: float) -> float:
    """Converte um valor codificado (-1 a +1) para a escala real do fator."""
    center = (high + low) / 2.0
    half_range = (high - low) / 2.0
    return float(center + x_coded * half_range)


def real_to_coded(x_real: float, low: float, high: float) -> float:
    """Converte um valor na escala real para a escala codificada."""
    if high <= low:
        raise ValueError("O nível máximo deve ser estritamente maior que o nível mínimo.")
    center = (high + low) / 2.0
    half_range = (high - low) / 2.0
    return float((x_real - center) / half_range)


def _normalize_factors(factors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    k = len(factors)
    if k < 2 or k > 4:
        raise ValueError("O delineamento fatorial 2^k no MVP aceita entre 2 e 4 fatores.")

    normalized = []
    used_codes: set[str] = set()

    for idx, f in enumerate(factors):
        code = str(f.get("code") or FACTOR_CODES[idx]).strip().upper()
        if not code or code in used_codes:
            raise ValueError(f"Código de fator inválido ou repetido: '{code}'.")
        used_codes.add(code)

        name = str(f.get("name", "")).strip()
        if not name:
            raise ValueError(f"O fator {code} precisa de um nome.")

        unit = str(f.get("unit", "")).strip()
        low = float(f["low"])
        high = float(f["high"])

        if high <= low:
            raise ValueError(
                f"No fator '{name}' ({code}), o nível máximo ({high}) deve ser maior que o mínimo ({low})."
            )

        normalized.append(
            {
                "code": code,
                "name": name,
                "unit": unit,
                "low": low,
                "high": high,
                "center": (high + low) / 2.0,
                "half_range": (high - low) / 2.0,
            }
        )

    return normalized


def _finalize_runs(
    std_rows: list[dict[str, Any]],
    randomize: bool,
    seed: int | None,
) -> tuple[list[dict[str, Any]], int | None]:
    total_runs = len(std_rows)
    if randomize:
        used_seed = (
            int(seed)
            if seed is not None
            else int(np.random.SeedSequence().generate_state(1)[0])
        )
        rng = np.random.default_rng(used_seed)
        perm = rng.permutation(total_runs)
    else:
        used_seed = None
        perm = np.arange(total_runs)

    runs: list[dict[str, Any]] = []
    for run_idx, row_idx in enumerate(perm, start=1):
        row = dict(std_rows[int(row_idx)])
        row["run_order"] = run_idx
        runs.append(row)
    return runs, used_seed


def generate_factorial_2k(
    factors: list[dict[str, Any]],
    replicates: int = 1,
    center_points: int = 0,
    randomize: bool = True,
    seed: int | None = None,
) -> dict[str, Any]:
    """
    Gera a matriz experimental de um fatorial completo 2^k em ordem padrão de Yates,
    com réplicas, pontos centrais e randomização opcional.
    """
    norm_factors = _normalize_factors(factors)
    k = len(norm_factors)

    if not isinstance(replicates, int) or replicates < 1:
        raise ValueError("O número de réplicas deve ser um inteiro maior ou igual a 1.")
    if not isinstance(center_points, int) or center_points < 0:
        raise ValueError("O número de pontos centrais deve ser um inteiro maior ou igual a 0.")

    base_count = 2**k
    std_rows: list[dict[str, Any]] = []
    std_order = 1

    # Pontos fatoriais em ordem padrão de Yates (A alterna mais rápido)
    for rep in range(1, replicates + 1):
        for i in range(base_count):
            coded: dict[str, float] = {}
            real: dict[str, float] = {}
            for j, f in enumerate(norm_factors):
                x_coded = 1.0 if ((i >> j) & 1) else -1.0
                coded[f["code"]] = x_coded
                real[f["code"]] = coded_to_real(x_coded, f["low"], f["high"])

            std_rows.append(
                {
                    "std_order": std_order,
                    "point_type": "factorial",
                    "replicate": rep,
                    "coded": coded,
                    "real": real,
                }
            )
            std_order += 1

    # Pontos centrais (x = 0 em todos os fatores)
    for cp in range(1, center_points + 1):
        coded = {f["code"]: 0.0 for f in norm_factors}
        real = {f["code"]: f["center"] for f in norm_factors}
        std_rows.append(
            {
                "std_order": std_order,
                "point_type": "center",
                "replicate": cp,
                "coded": coded,
                "real": real,
            }
        )
        std_order += 1

    runs, used_seed = _finalize_runs(std_rows, randomize, seed)

    return {
        "design_type": "factorial_2k",
        "k": k,
        "replicates": replicates,
        "center_points": center_points,
        "total_runs": len(std_rows),
        "randomized": randomize,
        "seed": used_seed,
        "factors": norm_factors,
        "runs": runs,
    }


def generate_ccd(
    factors: list[dict[str, Any]],
    alpha_type: str = "rotatable",
    replicates: int = 1,
    center_points: int = 3,
    randomize: bool = True,
    seed: int | None = None,
) -> dict[str, Any]:
    """
    Gera um delineamento Composto Central (CCD) para 2 a 4 fatores:
    pontos fatoriais 2^k, pontos axiais (±alpha) e pontos centrais.
    """
    norm_factors = _normalize_factors(factors)
    k = len(norm_factors)

    if not isinstance(replicates, int) or replicates < 1:
        raise ValueError("O número de réplicas deve ser um inteiro maior ou igual a 1.")
    if not isinstance(center_points, int) or center_points < 0:
        raise ValueError("O número de pontos centrais deve ser um inteiro maior ou igual a 0.")

    alpha_norm = alpha_type.strip().lower()
    if alpha_norm not in {"rotatable", "face_centered"}:
        raise ValueError("alpha_type deve ser 'rotatable' ou 'face_centered'.")

    alpha_axial = float((2**k) ** 0.25) if alpha_norm == "rotatable" else 1.0

    std_rows: list[dict[str, Any]] = []
    std_order = 1

    # 1. Pontos fatoriais
    base_count = 2**k
    for rep in range(1, replicates + 1):
        for i in range(base_count):
            coded: dict[str, float] = {}
            real: dict[str, float] = {}
            for j, f in enumerate(norm_factors):
                x_coded = 1.0 if ((i >> j) & 1) else -1.0
                coded[f["code"]] = x_coded
                real[f["code"]] = coded_to_real(x_coded, f["low"], f["high"])
            std_rows.append(
                {
                    "std_order": std_order,
                    "point_type": "factorial",
                    "replicate": rep,
                    "coded": coded,
                    "real": real,
                }
            )
            std_order += 1

    # 2. Pontos axiais (±alpha em cada eixo, demais fatores em 0)
    for axis_idx, axis_factor in enumerate(norm_factors):
        for sign in (-1.0, 1.0):
            coded = {f["code"]: 0.0 for f in norm_factors}
            real = {f["code"]: f["center"] for f in norm_factors}
            x_ax = sign * alpha_axial
            coded[axis_factor["code"]] = x_ax
            real[axis_factor["code"]] = coded_to_real(
                x_ax, axis_factor["low"], axis_factor["high"]
            )
            std_rows.append(
                {
                    "std_order": std_order,
                    "point_type": "axial",
                    "replicate": 1,
                    "coded": coded,
                    "real": real,
                }
            )
            std_order += 1

    # 3. Pontos centrais
    for cp in range(1, center_points + 1):
        coded = {f["code"]: 0.0 for f in norm_factors}
        real = {f["code"]: f["center"] for f in norm_factors}
        std_rows.append(
            {
                "std_order": std_order,
                "point_type": "center",
                "replicate": cp,
                "coded": coded,
                "real": real,
            }
        )
        std_order += 1

    runs, used_seed = _finalize_runs(std_rows, randomize, seed)

    return {
        "design_type": "ccd",
        "alpha_type": alpha_norm,
        "alpha_axial": alpha_axial,
        "k": k,
        "replicates": replicates,
        "center_points": center_points,
        "total_runs": len(std_rows),
        "randomized": randomize,
        "seed": used_seed,
        "factors": norm_factors,
        "runs": runs,
    }


def generate_box_behnken(
    factors: list[dict[str, Any]],
    center_points: int = 3,
    randomize: bool = True,
    seed: int | None = None,
) -> dict[str, Any]:
    """
    Gera um delineamento Box-Behnken para 3 ou 4 fatores (pares ±1 nas bordas + pontos centrais).
    """
    norm_factors = _normalize_factors(factors)
    k = len(norm_factors)
    if k not in (3, 4):
        raise ValueError(
            "O delineamento Box-Behnken aceita apenas 3 ou 4 fatores (para 2 fatores, utilize CCD ou Fatorial 2²)."
        )
    if not isinstance(center_points, int) or center_points < 0:
        raise ValueError("O número de pontos centrais deve ser um inteiro maior ou igual a 0.")

    std_rows: list[dict[str, Any]] = []
    std_order = 1

    # Pares fatoriais ±1 com os demais fatores em 0
    for i, j in combinations(range(k), 2):
        for x_j in (-1.0, 1.0):
            for x_i in (-1.0, 1.0):
                coded = {f["code"]: 0.0 for f in norm_factors}
                real = {f["code"]: f["center"] for f in norm_factors}
                fi = norm_factors[i]
                fj = norm_factors[j]
                coded[fi["code"]] = x_i
                real[fi["code"]] = coded_to_real(x_i, fi["low"], fi["high"])
                coded[fj["code"]] = x_j
                real[fj["code"]] = coded_to_real(x_j, fj["low"], fj["high"])
                std_rows.append(
                    {
                        "std_order": std_order,
                        "point_type": "edge",
                        "replicate": 1,
                        "coded": coded,
                        "real": real,
                    }
                )
                std_order += 1

    # Pontos centrais
    for cp in range(1, center_points + 1):
        coded = {f["code"]: 0.0 for f in norm_factors}
        real = {f["code"]: f["center"] for f in norm_factors}
        std_rows.append(
            {
                "std_order": std_order,
                "point_type": "center",
                "replicate": cp,
                "coded": coded,
                "real": real,
            }
        )
        std_order += 1

    runs, used_seed = _finalize_runs(std_rows, randomize, seed)

    return {
        "design_type": "box_behnken",
        "alpha_axial": None,
        "k": k,
        "replicates": 1,
        "center_points": center_points,
        "total_runs": len(std_rows),
        "randomized": randomize,
        "seed": used_seed,
        "factors": norm_factors,
        "runs": runs,
    }