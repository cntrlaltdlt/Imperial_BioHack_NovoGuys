"""End-to-end pipeline: `uv run novoguys --help`.

Each stage can be run on its own so we can work in parallel, e.g.
    uv run novoguys check
    uv run novoguys images --limit 20
"""

from __future__ import annotations

import argparse
import sys

from novoguys import paths
from novoguys.images import list_images, read_spectrum_image


def cmd_check(_: argparse.Namespace) -> int:
    missing = paths.check_data()
    if missing:
        print("Missing data folders: " + ", ".join(missing))
        print("Download the template (see README) and copy its data/ folder into the repo root.")
        return 1
    n_images = len(list_images(paths.SPECTRA_IMAGES))
    print(f"Data OK: {n_images} spectrum images found.")
    return 0


def cmd_images(args: argparse.Namespace) -> int:
    images = list_images(paths.SPECTRA_IMAGES)[: args.limit or None]
    for path in images:
        spectrum = read_spectrum_image(path)
        print(f"{spectrum.spectrum_id}: {len(spectrum.peaks)} peaks")
    return 0


def cmd_run(_: argparse.Namespace) -> int:
    # TODO: images -> molecules -> binders -> write submission_files/ in the
    # exact format of the template's filled-in example.
    raise NotImplementedError("pipeline.run")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="novoguys", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("check", help="check the data folders are in place").set_defaults(
        func=cmd_check
    )

    p_images = sub.add_parser("images", help="stage 1: read spectrum images")
    p_images.add_argument("--limit", type=int, default=0, help="only process N images")
    p_images.set_defaults(func=cmd_images)

    sub.add_parser("run", help="full pipeline -> submission_files/").set_defaults(func=cmd_run)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
