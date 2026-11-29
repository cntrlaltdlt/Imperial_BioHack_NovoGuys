# Three-minute live demo: narration and click list

For whoever drives the laptop at the pitch. The brief asks the pitch to teach the
approach, **show it working**, say what is next, and answer the unknown-molecule
question. This script does all four while driving the viewer.

About 390 spoken words over 180 seconds, which is a relaxed 2.2 words a second —
the gaps are there because clicking takes time. Every number below was measured
from this repository; the sources are in the last section.

**Before you start**

- `uv run biohack-web --open`, and leave it running for a minute first. The server
  extracts the example figures at startup, so the demo opens instantly.
- Dark theme (the ◐ button). Browser at 100% zoom, full screen.
- **Pick the source deliberately.** For anything recorded or screen-shared beyond
  the judging room, choose *Invented example spectra* — the challenge images are a
  third-party library we may not republish. Live, in the room, either is fine.
- Have one spectrum image saved on the desktop for the upload moment.

---

## Shot list

| Time | What you do | What you say |
| --- | --- | --- |
| 0:00–0:20 | **Overview** tab, full screen. | A collaborator sent us fifteen hundred pictures of mass spectra instead of the data. No peak lists, no files — just images. This is our pipeline, running offline on this laptop. |
| 0:20–0:35 | Point at the four numbers across the top. | Two thousand spectra out of fifteen hundred and forty-five images, because some pictures hold three stacked panels. Nineteen ninety-one of them got a molecule. All five proteins got an answer. |
| 0:35–0:50 | **Explorer**, click one figure. Let the overlay land. | Here is one figure, and everything coloured on it is what our own extractor found. Green is the panel and its axis. Grey is each tick number it read. Blue is every peak it measured. Orange is a printed label matched to its peak. |
| 0:50–1:10 | Scroll to **stage 2**. Point at the two equations and the residual tile. | It reads the tick numbers for a rough scale, then sharpens that using the printed labels, which carry three to five decimals. On this figure the labels sit within a few hundredths of a dalton of where the axis puts them. |
| 1:10–1:25 | Scroll to **stage 3**, point at the MGF block. | That becomes the spectrum we submit. Peaks, and only the header fields actually printed on the page. If the figure does not show the collision energy, we do not write one. |
| 1:25–1:50 | Scroll to **stage 4**. Point at the mirror plot. | Then we name it. Each spectrum is searched against a hundred and fifty-six thousand references. Above the line is what we read off the picture, below is the library match. When nothing matches well, we fragment fifteen hundred candidate structures in silico and keep whichever explains the peaks best. |
| 1:50–2:05 | Back to **Overview**, point at *How sure are we?* | We also grade our own answers, and we measured what each grade is worth rather than assuming. High is right eighty percent of the time, medium sixty-seven, low twenty-one. That is the honest picture. |
| 2:05–2:25 | **Explorer**. Drag your own image onto the page. Let it run. | You said you would run this yourselves — so can anyone. Drop in any spectrum picture and it goes through the same extractor and the same search. Nothing leaves the machine. |
| 2:25–2:45 | **Binders** tab. Drag one viewer to rotate it. | For the binders we re-implemented the Vina scoring function in NumPy, so it installs anywhere. Here is each protein's top three guesses, docked in its pocket. Rank one is the pose in our submission. |
| 2:45–3:00 | Stay on the rotating pocket, or open stage 5 on a spectrum. | And with no library and no database at all? From the precursor and the fragments alone we get the true molecular formula first for fifty-three percent of held-out spectra, and in the top five for seventy-three. That is the honest starting point for a molecule nobody has seen before. |

---

## If you are asked

- **"What would you do with another week?"** Fix the weakest link: only a quarter
  of the peaks we find are read to within 0.01 Da, and four in five figures print
  no precursor. Better label OCR lifts the identification rate more than any
  change to the search would.
- **"Is the candidate route any good?"** No, and we say so on the page. Those
  answers are right 13–31% of the time, so every one of them is graded Low. It is
  a lead for a chemist, not an answer.
- **"Did you look up the library the spectra came from?"** No. The extractor is
  ours, the search runs against the library we were given, and nothing in the
  pipeline touches the network.

## Where each number comes from

| Claim | Source |
| --- | --- |
| 1,545 images, 2,000 spectra, 148 stacked | `/api/overview`, from `submission_files/spectra.mgf` |
| 1,991 named, five targets answered | `structures.csv`, `targets.csv`, both pass `biohack-check` |
| 156,514 reference spectra, 1,500 candidates | library index built at server start |
| High 80%, medium 67%, low 21% | `biohack-identify --calibrate`, 660 held-out trials |
| Formula first 53%, top five 73% | `biohack.identify.denovo --evaluate`, 189 held-out spectra |
| Vina scoring in NumPy | `src/biohack/bind/scoring.py` |

**Do not claim** that the docked poses are measured affinities, or that a re-docked
rank 2 or 3 is the pose we submitted — re-docking moved target 1's rank-1 molecule
2.7 Å on this machine. The viewer labels those "re-docked" for exactly that reason.
