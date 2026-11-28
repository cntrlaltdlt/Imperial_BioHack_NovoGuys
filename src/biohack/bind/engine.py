"""Running the docking: configuration, grid caching and one molecule at a time.

Two caches live under `cache/bind/`, both keyed by a hash of the settings that
produced them, so changing the grid spacing or the search effort invalidates
them rather than silently mixing results:

* **grids** — the receptor energy field per target. Minutes to build, reused by
  every molecule and every rerun.
* **scores** — one file per molecule, holding its best pose in each of the five
  boxes. This is what makes an interrupted run cheap to resume.

Nothing here touches the network.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from biohack.bind.chem import canonical_type_keys
from biohack.bind.ligand import Ligand, LigandError, LigandFilter, prepare_ligand
from biohack.bind.pockets import Pocket, read_pockets
from biohack.bind.receptor import Receptor, load_receptor
from biohack.bind.scoring import GridMaps, affinity, build_grid_maps
from biohack.bind.search import Pose, SearchSettings, dock_conformers

TARGET_IDS = (1, 2, 3, 4, 5)


@dataclass(frozen=True)
class DockingConfig:
    """Everything that decides what a docking run produces."""

    proteins_dir: Path = Path("data/proteins")
    cache_dir: Path = Path("cache/bind")
    grid_spacing: float = 0.4
    n_conformers: int = 16
    keep_waters: bool = False
    search: SearchSettings = field(default_factory=SearchSettings)
    limits: LigandFilter = field(default_factory=LigandFilter)

    def fingerprint(self) -> str:
        """Short hash of the settings, used to namespace the caches."""
        payload = {
            # Bumped whenever the meaning of a cached file changes, so an old
            # cache is bypassed rather than silently misread.
            "cache_format": 2,
            "grid_spacing": self.grid_spacing,
            "n_conformers": self.n_conformers,
            "keep_waters": self.keep_waters,
            "search": asdict(self.search),
            "limits": asdict(self.limits),
        }
        blob = json.dumps(payload, sort_keys=True).encode()
        return hashlib.sha256(blob).hexdigest()[:12]


@dataclass(frozen=True)
class DockingResult:
    """What one molecule scored in one box."""

    target_id: int
    affinity: float
    """kcal/mol after the rotatable-bond correction; lower binds better."""
    raw_energy: float
    conformer_index: int
    coords: np.ndarray


def _ligand_cache_path(config: DockingConfig, smiles: str) -> Path:
    digest = hashlib.sha256(smiles.encode()).hexdigest()[:16]
    # Two levels of fan-out so no single directory holds thousands of files.
    return config.cache_dir / "scores" / config.fingerprint() / digest[:2] / f"{digest}.npz"


def _grid_cache_path(config: DockingConfig, target_id: int) -> Path:
    return config.cache_dir / "grids" / config.fingerprint() / f"target_{target_id}.npz"


def load_targets(config: DockingConfig) -> tuple[dict[int, Receptor], dict[int, Pocket]]:
    """Parse the five PDB files and their docking boxes."""
    pockets = read_pockets(config.proteins_dir / "pockets.csv")
    receptors = {
        target_id: load_receptor(
            config.proteins_dir / f"target_{target_id}.pdb", keep_waters=config.keep_waters
        )
        for target_id in sorted(pockets)
    }
    return receptors, pockets


def get_grids(config: DockingConfig, target_id: int, rebuild: bool = False) -> GridMaps:
    """Load a target's grid maps from cache, building them if needed."""
    path = _grid_cache_path(config, target_id)
    pockets = read_pockets(config.proteins_dir / "pockets.csv")
    pocket = pockets[target_id]

    if path.exists() and not rebuild:
        with np.load(path) as stored:
            return GridMaps(
                origin=stored["origin"],
                spacing=float(stored["spacing"]),
                attractive=stored["attractive"],
                repulsive=stored["repulsive"],
                type_index={tuple(key): index for index, key in enumerate(_decode_keys(stored))},
                pocket=pocket,
            )

    receptor = load_receptor(
        config.proteins_dir / f"target_{target_id}.pdb", keep_waters=config.keep_waters
    )
    keys = canonical_type_keys()
    grids = build_grid_maps(
        receptor.atoms, pocket, set(keys), spacing=config.grid_spacing
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    ordered = sorted(grids.type_index, key=lambda key: grids.type_index[key])
    # Write then rename, so interrupting a build that takes a minute cannot
    # leave a truncated file for the next run to trip over.
    temporary = path.with_suffix(".tmp.npz")
    np.savez_compressed(
        temporary,
        origin=grids.origin,
        spacing=grids.spacing,
        attractive=grids.attractive,
        repulsive=grids.repulsive,
        keys=np.array(ordered, dtype=float),
    )
    temporary.replace(path)
    return grids


def _decode_keys(stored: np.lib.npyio.NpzFile) -> list[tuple[float, bool, bool, bool]]:
    return [
        (float(row[0]), bool(row[1]), bool(row[2]), bool(row[3])) for row in stored["keys"]
    ]


def dock_molecule(
    smiles: str,
    config: DockingConfig,
    grids: dict[int, GridMaps],
    use_cache: bool = True,
) -> list[DockingResult]:
    """Dock one molecule into every prepared box.

    Args:
        smiles: the molecule to dock.
        config: run settings, also deciding where the cache lives.
        grids: prepared grid maps, keyed by target id.
        use_cache: read and write the per-molecule cache.

    Returns:
        One `DockingResult` per target, in target order.

    Raises:
        LigandError: the molecule could not be prepared (too big, unparsable,
            would not embed). Callers are expected to record and skip these.
    """
    cache_path = _ligand_cache_path(config, smiles)
    if use_cache and cache_path.exists():
        cached = _read_cache(cache_path, sorted(grids))
        if cached is not None:
            return cached

    ligand = prepare_ligand(
        smiles, n_conformers=config.n_conformers, limits=config.limits
    )

    results: list[DockingResult] = []
    for target_id in sorted(grids):
        grid = grids[target_id]
        if not _fits_in_box(ligand, grid.pocket):
            # A molecule that cannot physically sit in the box is not a binder
            # for this target; score it as hopeless rather than wasting a search.
            results.append(
                DockingResult(
                    target_id=target_id,
                    affinity=0.0,
                    raw_energy=0.0,
                    conformer_index=0,
                    coords=np.zeros((len(ligand.atoms), 3)),
                )
            )
            continue
        pose: Pose = dock_conformers(
            ligand.conformers,
            ligand.atoms,
            grid,
            tree=ligand.torsions,
            settings=config.search,
        )
        results.append(
            DockingResult(
                target_id=target_id,
                affinity=affinity(pose.raw_energy, ligand.n_rotatable_bonds),
                raw_energy=pose.raw_energy,
                conformer_index=pose.conformer_index,
                coords=pose.coords,
            )
        )

    if use_cache:
        _write_cache(cache_path, results)
    return results


def _fits_in_box(ligand: Ligand, pocket: Pocket) -> bool:
    """Could this molecule fit inside the box in any orientation?

    A conservative test: the smallest sphere around the ligand's centroid has to
    fit inside the largest sphere that fits in the box.
    """
    return ligand.bounding_radius <= float(np.min(pocket.size)) / 2.0


def _read_cache(path: Path, target_ids: list[int]) -> list[DockingResult] | None:
    try:
        with np.load(path) as stored:
            if sorted(int(t) for t in stored["target_ids"]) != sorted(target_ids):
                return None
            return [
                DockingResult(
                    target_id=int(stored["target_ids"][index]),
                    affinity=float(stored["affinities"][index]),
                    raw_energy=float(stored["raw_energies"][index]),
                    conformer_index=int(stored["conformer_indices"][index]),
                    coords=stored["coords"][index],
                )
                for index in range(len(stored["target_ids"]))
            ]
    except (OSError, KeyError, ValueError):
        return None  # a half-written cache file is not worth crashing over


def _write_cache(path: Path, results: list[DockingResult]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp.npz")
    np.savez_compressed(
        temporary,
        target_ids=np.array([r.target_id for r in results]),
        affinities=np.array([r.affinity for r in results]),
        raw_energies=np.array([r.raw_energy for r in results]),
        conformer_indices=np.array([r.conformer_index for r in results]),
        coords=np.stack([r.coords for r in results]),
    )
    temporary.replace(path)  # atomic, so an interrupted run leaves no rubble


__all__ = [
    "DockingConfig",
    "DockingResult",
    "LigandError",
    "TARGET_IDS",
    "dock_molecule",
    "get_grids",
    "load_targets",
]
