"""Command line: extract spectra from images into an MGF file.

    uv run biohack-extract                       # every image in data/spectra_images
    uv run biohack-extract path/to/0001.png ...  # just these images
"""

from __future__ import annotations

import argparse
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from biohack.extract.mgf import write_mgf
from biohack.extract.pipeline import Spectrum, extract_image

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg"}


def _extract_or_empty(path: Path) -> list[Spectrum]:
    """Extract one image; a failure yields an empty spectrum, not a crash."""
    try:
        return extract_image(path)
    except Exception as error:  # noqa: BLE001 - one bad image must not stop the run
        print(f"warning: {path.name}: {error!r}", file=sys.stderr)
        return [Spectrum(path.stem)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("images", nargs="*", type=Path, help="image files (default: all)")
    parser.add_argument("--image-dir", type=Path, default=Path("data/spectra_images"))
    parser.add_argument("--output", type=Path, default=Path("submission_files/spectra.mgf"))
    parser.add_argument("--workers", type=int, default=None, help="parallel processes")
    arguments = parser.parse_args()

    images = arguments.images or sorted(
        path for path in arguments.image_dir.iterdir() if path.suffix.lower() in IMAGE_SUFFIXES
    )
    with ProcessPoolExecutor(arguments.workers) as pool:
        results = list(pool.map(_extract_or_empty, images, chunksize=4))
    spectra = [spectrum for result in results for spectrum in result]
    write_mgf(spectra, arguments.output)
    print(f"wrote {len(spectra)} spectra from {len(images)} images to {arguments.output}")


if __name__ == "__main__":
    main()
