"""Where everything lives. Paths are relative to the repo root so the judges can re-run us."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

DATA = ROOT / "data"
SPECTRA_IMAGES = DATA / "spectra_images"  # ~1,500 MS/MS spectrum pictures
MS_DATABASE = DATA / "ms_database"  # reference library 1: spectra + structures
CANDIDATES = DATA / "candidates"  # reference library 2: structures, no spectra
PROTEINS = DATA / "proteins"  # 5 targets + binding pocket details

SUBMISSION = ROOT / "submission_files"  # answers; match the provided examples exactly
OUTPUTS = ROOT / "outputs"  # intermediate results (git-ignored)


def check_data() -> list[str]:
    """Return the names of any expected data folders that are missing."""
    expected = [SPECTRA_IMAGES, MS_DATABASE, CANDIDATES, PROTEINS]
    return [p.relative_to(ROOT).as_posix() for p in expected if not p.is_dir()]
