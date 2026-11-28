# How accurate is the peak extraction?

The challenge images come with no answer key, so there is nothing to check
the extracted peaks against directly. This measures them anyway, using the
reference library as a stand-in for truth.

## The method

Where an extracted spectrum matches a library entry very confidently
(similarity ≥ 0.80, same precursor, not an analogue), that library entry is
almost certainly the same compound measured properly. Its peak list then
serves as a ground truth for the peaks we read off the picture, and the
difference between the two is our error.

This is circular in one narrow sense — a badly extracted spectrum will not
match anything, so the spectra being measured are the ones that worked. It
says how accurate the peaks are *when identification succeeds*, which is
exactly the quantity that matters for everything downstream. It is not a
substitute for the synthetic-image harness, which measures recall on
figures whose contents are known in advance.

542 of the 2,000 extracted spectra qualified, giving 14,896 matched peaks.

## m/z accuracy, by how prominent the peak is

| Peak intensity | Peaks | Median \|error\| | 95th percentile |
| --- | --- | --- | --- |
| Strong (≥ 15%) | 2,214 | **0.0001 Da** | 0.0789 Da |
| Small (5–15%) | 2,443 | 0.0236 Da | 0.2564 Da |
| Faint (< 5%) | 10,239 | 0.0624 Da | 0.3342 Da |
| All | 14,896 | 0.0422 Da | 0.3065 Da |

Median signed error is +0.0000 Da, so there is no systematic bias in
either direction.

The split is not a coincidence. Figures print an m/z next to their
prominent peaks and leave the rest unlabelled, so a strong peak's value is
read as text and is essentially exact, while a faint peak's value has to be
measured from where its stick sits on the axis.

## Is the remaining error fixable?

For the 449 spectra with at least five unlabelled matched peaks, the error
splits into a per-spectrum offset (a calibration that is slightly wrong)
and scatter around it (noise in locating each stick):

| | Median | 90th percentile |
| --- | --- | --- |
| Per-spectrum offset | 0.0094 Da | 0.0764 Da |
| Per-spectrum scatter | 0.0460 Da | 0.1333 Da |

Scatter dominates offset, and only 10 of 449 spectra are offset-dominated.
In other words the axis calibration is sound and what remains is the cost
of measuring a thin line's position on a raster image. At typical plot
scales 0.046 Da is about a quarter of one pixel, so there is little left to
win: a better calibration would not help, and only drawing the figures at
higher resolution would.

## What this means downstream

Identification was built around these numbers rather than against a guess.
Matching now holds a labelled peak to 0.02 Da and an unlabelled one to
0.45 Da, instead of applying one loose tolerance to both, which is worth
about 2–4 percentage points of top-1 accuracy.

## Reproducing

The audit lives in `src/biohack/extract/audit.py`:

```
uv run biohack-audit
```
