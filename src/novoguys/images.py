"""Stage 1: read MS/MS spectrum pictures (35% of the score).

Goal: for each image, recover the peak list (m/z, relative intensity) and any header
details printed on the figure (e.g. precursor m/z, adduct, collision energy).

Suggested approach:
  1. Locate the plot area and axes (OpenCV line detection on the axis lines).
  2. Read axis tick labels to calibrate pixel -> m/z and pixel -> intensity.
     Must be our own OCR/model, not a general-purpose LLM call.
  3. Detect vertical peak bars (column-wise scan of the binarised plot area).
  4. Read peak annotations / header text where present to refine m/z values.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Peak:
    mz: float
    intensity: float  # relative, 0-100 (or 0-1, pick one and stick to it)


@dataclass
class Spectrum:
    spectrum_id: str  # usually the image file stem
    peaks: list[Peak] = field(default_factory=list)
    header: dict[str, str] = field(default_factory=dict)  # precursor m/z, adduct, ...

    @property
    def precursor_mz(self) -> float | None:
        value = self.header.get("precursor_mz")
        return float(value) if value is not None else None


IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}


def list_images(folder: Path) -> list[Path]:
    return sorted(p for p in folder.rglob("*") if p.suffix.lower() in IMAGE_SUFFIXES)


def read_spectrum_image(path: Path) -> Spectrum:
    """Extract peaks and header details from one spectrum picture."""
    # TODO(stage 1): axis detection -> calibration -> peak detection -> header OCR
    raise NotImplementedError("images.read_spectrum_image")
