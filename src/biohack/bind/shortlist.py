"""Narrowing 1,748 molecules down to the ones worth docking properly.

Docking every identified molecule at full effort is the honest thing to want
and the wrong thing to do: measured on this set it takes about fifteen hours,
and all but five of those molecules are decoys. The effort is better spent
unevenly.

So the run goes in two passes. A cheap pass ranks everything — fewer
conformers, a shorter search, one refinement — which is enough to tell a
plausible binder from a molecule that cannot sit in the pocket at all. This
module then takes the leaders for each target and writes them out as a smaller
`structures.csv`, which the second pass docks at full effort to produce the
submitted answers and poses.

The risk of a funnel is that the cheap pass discards the true binder before the
expensive pass ever sees it, so the shortlist is deliberately generous: a few
dozen per target rather than a handful, and the union across targets, since a
molecule that looks mediocre everywhere may still be the best available
somewhere.
"""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np

from biohack.bind.report import Molecule


def shortlist_per_target(
    molecules: list[Molecule],
    combined: np.ndarray,
    target_ids: list[int],
    per_target: int = 40,
) -> list[Molecule]:
    """The best `per_target` molecules for each target, as one merged list.

    Args:
        molecules: the docked molecules, in the row order of `combined`.
        combined: ``(n_molecules, n_targets)`` scores, lower being better.
            Unmeasured entries are expected to be ``inf`` and are skipped.
        target_ids: column order, used only for the length.
        per_target: how many to keep per target before merging.

    Returns:
        The union, in a stable order. Fewer than
        ``per_target * len(target_ids)`` when targets agree on their leaders,
        which they generally do.
    """
    keep: dict[str, Molecule] = {}
    for column in range(len(target_ids)):
        order = np.argsort(combined[:, column])
        taken = 0
        for row in order:
            if taken >= per_target:
                break
            if not np.isfinite(combined[row, column]):
                continue  # never docked here; nothing to promote
            molecule = molecules[int(row)]
            keep.setdefault(molecule.smiles, molecule)
            taken += 1
    return list(keep.values())


def write_structures(path: Path, molecules: list[Molecule]) -> int:
    """Write molecules back out in `structures.csv` form.

    One row per spectrum, so the second pass rediscovers the same grouping and
    the same spare spectrum IDs for the free lower-ranked guesses.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = 0
    with path.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["spectrum_id", "smiles", "inchikey14"])
        for molecule in molecules:
            for spectrum_id in molecule.spectrum_ids:
                writer.writerow([spectrum_id, molecule.smiles, ""])
                rows += 1
    return rows
