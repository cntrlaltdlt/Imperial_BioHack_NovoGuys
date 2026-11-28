"""Stage 2: spectrum -> molecular structure (25% of the score).

Two cases:
  A. The compound is in ms_database/ (has a reference spectrum):
     filter by precursor m/z, then rank by spectral similarity (e.g. cosine /
     modified cosine on matched peaks).
  B. The compound is only in candidates/ (structure, no spectrum):
     filter by precursor mass (from formula / exact mass via RDKit), then rank by
     how well predicted fragments of each candidate explain the observed peaks.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from novoguys.images import Spectrum


@dataclass
class Match:
    spectrum_id: str
    smiles: str
    score: float
    source: str  # "ms_database" or "candidates"


def cosine_similarity(
    a: Spectrum, b: Spectrum, tolerance: float = 0.01, mz_power: float = 0.0
) -> float:
    """Greedy peak-matched cosine score between two spectra (0-1)."""
    if not a.peaks or not b.peaks:
        return 0.0
    a_mz = np.array([p.mz for p in a.peaks])
    b_mz = np.array([p.mz for p in b.peaks])
    a_w = np.array([p.intensity for p in a.peaks]) * (a_mz**mz_power if mz_power else 1)
    b_w = np.array([p.intensity for p in b.peaks]) * (b_mz**mz_power if mz_power else 1)

    pairs = [
        (abs(a_mz[i] - b_mz[j]), i, j)
        for i in range(len(a_mz))
        for j in range(len(b_mz))
        if abs(a_mz[i] - b_mz[j]) <= tolerance
    ]
    used_a: set[int] = set()
    used_b: set[int] = set()
    total = 0.0
    for _, i, j in sorted(pairs):
        if i in used_a or j in used_b:
            continue
        used_a.add(i)
        used_b.add(j)
        total += a_w[i] * b_w[j]
    norm = np.linalg.norm(a_w) * np.linalg.norm(b_w)
    return float(total / norm) if norm else 0.0


def identify(spectrum: Spectrum) -> list[Match]:
    """Return ranked structure guesses for one spectrum (best first)."""
    # TODO(stage 2): load libraries once, precursor filter, case A then case B
    raise NotImplementedError("molecules.identify")
