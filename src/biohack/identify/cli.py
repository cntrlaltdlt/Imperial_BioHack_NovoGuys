"""Command line: name the molecule behind each extracted spectrum.

    uv run biohack-identify              # write submission_files/structures.csv
    uv run biohack-identify --evaluate   # accuracy on held-out library spectra
"""

from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path

from biohack.identify.candidates import load_candidates
from biohack.identify.evaluate import evaluate, evaluate_pipeline
from biohack.identify.library import load_index
from biohack.identify.pipeline import identify_all, read_queries, write_structures


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--spectra", type=Path, default=Path("submission_files/spectra.mgf"))
    parser.add_argument("--library", type=Path, default=Path("data/ms_database/library.mgf"))
    parser.add_argument("--candidates", type=Path, default=Path("data/candidates/candidates.csv"))
    parser.add_argument("--output", type=Path, default=Path("submission_files/structures.csv"))
    parser.add_argument("--evaluate", action="store_true", help="run the held-out check instead")
    parser.add_argument("--n-eval", type=int, default=300)
    arguments = parser.parse_args()

    print("loading library index (built on first run, cached afterwards)...", flush=True)
    library = load_index(arguments.library)
    print(f"  {len(library)} reference spectra", flush=True)

    if arguments.evaluate:
        scores = evaluate(library, n_spectra=arguments.n_eval)
        print(f"search only, held-out spectra tested: {scores['spectra']:.0f}")
        print(f"  top-1 with header:    {scores['top1_with_header']:.1%}")
        print(f"  top-1 without header: {scores['top1_without_header']:.1%}")

        candidates = load_candidates(arguments.candidates)
        whole = evaluate_pipeline(library, candidates, n_spectra=min(arguments.n_eval, 200))
        print(f"whole pipeline, spectra tested: {whole['spectra']:.0f}")
        print(f"  top-1:                      {whole['top1']:.1%}")
        print(f"  lost by preferring candidate: {whole['lost_to_candidate']:.1%}")
        return

    queries = read_queries(arguments.spectra)
    print(f"{len(queries)} spectra to identify", flush=True)
    candidates = load_candidates(arguments.candidates)
    print(f"{len(candidates)} candidate structures", flush=True)

    results = identify_all(queries, library, candidates, progress=True)
    write_structures(results, arguments.output)

    counts = Counter(result.source for result in results)
    named = sum(1 for result in results if result.smiles)
    print(f"wrote {arguments.output}: {named}/{len(results)} named")
    for source, count in counts.most_common():
        print(f"  {source}: {count}")


if __name__ == "__main__":
    main()
