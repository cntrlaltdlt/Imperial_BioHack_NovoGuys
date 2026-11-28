"""Shared atom typing for the Vina scoring function.

Vina scores heavy atoms only, and each atom needs four properties:

* an X-Score radius, used to turn a centre-to-centre distance into a *surface*
  distance ``s = r_ij - R_i - R_j``;
* whether it is hydrophobic (carbon not bonded to N/O, or a halogen);
* whether it can donate a hydrogen bond;
* whether it can accept one.

Receptor atoms get these from `biohack.bind.receptor`, ligand atoms from
`biohack.bind.ligand`. Both end up as the same small record so the scoring code
does not care where an atom came from.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

# X-Score van der Waals radii, in angstrom. Vina's `xs_radius`.
XS_RADII: dict[str, float] = {
    "C": 1.9,
    "N": 1.8,
    "O": 1.7,
    "S": 2.0,
    "P": 2.1,
    "F": 1.5,
    "CL": 1.8,
    "BR": 2.0,
    "I": 2.2,
}

# Everything Vina lumps together as "metal" (its `Met_D` type): radius 1.2, not
# hydrophobic, and treated as a hydrogen bond donor towards whatever it
# coordinates.
METALS: frozenset[str] = frozenset(
    {
        "MG", "MN", "ZN", "CA", "FE", "NI", "CO", "CU", "NA", "K",
        "CD", "HG", "MO", "W", "V", "CR", "SR", "BA", "AL",
    }
)
METAL_RADIUS = 1.2

HALOGENS: frozenset[str] = frozenset({"F", "CL", "BR", "I"})

# Vina's default weights (AutoDock Vina 1.2, `vina` scoring function).
W_GAUSS1 = -0.035579
W_GAUSS2 = -0.005156
W_REPULSION = 0.840245
W_HYDROPHOBIC = -0.035069
W_HBOND = -0.587439
W_ROT = 0.058460

# Vina ignores pairs further apart than 8 A of surface distance.
CUTOFF = 8.0


def xs_radius(element: str) -> float:
    """X-Score radius for an element symbol (case-insensitive)."""
    key = element.strip().upper()
    if key in METALS:
        return METAL_RADIUS
    return XS_RADII.get(key, 1.9)


def is_scored_element(element: str) -> bool:
    """True for heavy atoms Vina scores. Hydrogens and unknowns are dropped."""
    key = element.strip().upper()
    return key in XS_RADII or key in METALS


# Which (hydrophobic, donor, acceptor) combinations each dockable element's
# typing rules in `biohack.bind.ligand` can actually produce. Listing them per
# element, rather than writing the finished keys out by hand, keeps this in step
# with those rules. The hand-written list this replaced was missing the two
# nitrogen types that carry no free lone pair — an amide or sulfonamide
# nitrogen, a protonated amine, an N-substituted pyrrole — which is most
# molecules, and each one was skipped rather than docked.
_LIGAND_FLAGS: dict[str, tuple[tuple[bool, bool, bool], ...]] = {
    # Carbon is hydrophobic unless it is bonded to nitrogen or oxygen.
    "C": ((True, False, False), (False, False, False)),
    # Halogens are always hydrophobic and never hydrogen bond.
    "F": ((True, False, False),),
    "CL": ((True, False, False),),
    "BR": ((True, False, False),),
    "I": ((True, False, False),),
    # Nitrogen donates when it carries a hydrogen and accepts when its lone pair
    # is free. The two are independent, so all four combinations occur.
    "N": (
        (False, False, False),
        (False, False, True),
        (False, True, False),
        (False, True, True),
    ),
    # Oxygen always has a lone pair to spare, with or without a hydrogen.
    "O": ((False, False, True), (False, True, True)),
    # Sulfur and phosphorus are polar in Vina's typing: neither hydrophobic nor
    # hydrogen bonding.
    "S": ((False, False, False),),
    "P": ((False, False, False),),
}


def canonical_type_keys() -> list[tuple[float, bool, bool, bool]]:
    """Every ligand atom type our typing rules can produce.

    Grid maps are built per ligand atom type, so fixing the set up front means a
    target's maps are computed once and reused for every molecule, instead of
    being rebuilt whenever a new element turns up. The cost of a type that goes
    unused is a few megabytes; the cost of one that is missing is the whole
    molecule, because `GridMaps.indices_for` raises and the caller skips it. The
    set therefore has to be exhaustive rather than merely typical, which is what
    `_LIGAND_FLAGS` is for.

    Metals are absent deliberately. They are typed and scored as *receptor*
    atoms, but `biohack.bind.ligand.DOCKABLE_ELEMENTS` rejects a molecule
    containing one before it is ever typed, so no ligand atom reaches the metal
    radius.
    """
    keys: list[tuple[float, bool, bool, bool]] = []
    for element, combinations in _LIGAND_FLAGS.items():
        radius = XS_RADII[element]
        for hydrophobic, donor, acceptor in combinations:
            key = (radius, hydrophobic, donor, acceptor)
            if key not in keys:  # two elements may share a radius and flags
                keys.append(key)
    return keys


@dataclass(frozen=True)
class AtomTable:
    """Typed heavy atoms, as parallel arrays.

    Attributes:
        coords: ``(n, 3)`` float array of coordinates in angstrom.
        radius: ``(n,)`` X-Score radii.
        hydrophobic: ``(n,)`` bool.
        donor: ``(n,)`` bool, can donate a hydrogen bond.
        acceptor: ``(n,)`` bool, can accept one.
    """

    coords: np.ndarray
    radius: np.ndarray
    hydrophobic: np.ndarray
    donor: np.ndarray
    acceptor: np.ndarray

    def __len__(self) -> int:
        return len(self.radius)

    def type_keys(self) -> list[tuple[float, bool, bool, bool]]:
        """One hashable key per atom; atoms sharing a key share a grid map."""
        return [
            (float(r), bool(h), bool(d), bool(a))
            for r, h, d, a in zip(
                self.radius, self.hydrophobic, self.donor, self.acceptor, strict=True
            )
        ]
