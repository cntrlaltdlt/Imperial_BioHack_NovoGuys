"""NovoGuys: Novogaia track, Needles in a Haystack.

Three stages, one module each:

    images.py     spectrum picture  -> peak list + header details   (35% of score)
    molecules.py  peak list         -> molecular structure          (25%)
    binders.py    structures        -> binder per protein + pose    (10% + 5%)

pipeline.py wires them together and writes submission_files/.
Everything must run offline: no web, database or general-purpose model calls at run time.
"""

__version__ = "0.1.0"
