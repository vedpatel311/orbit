# Suggested tags and related pages

Written by `suggest_eval.py`. 40 made-up notes with 10 subjects, model `all-MiniLM-L6-v2`, on Darwin arm64.
2 notes have no second one on their subject. The notes and their subjects were written for this test by Orbit's author, and there are few of them, so treat the numbers as a comparison and not as what your own notes will give.

## On the 20 test notes

| What | Compared by | Precision | Recall | F1 | No suggestion |
| --- | --- | --- | --- | --- | --- |
| Related pages | Meaning (Orbit) | 0.58 | 0.12 | 0.21 | 0.60 |
| Tags | Meaning (Orbit) | 0.50 | 0.28 | 0.36 | 0.50 |
| Related pages | Shared words | 0.16 | 0.12 | 0.14 | 0.15 |
| Tags | Shared words | 0.13 | 0.11 | 0.12 | 0.35 |

## Least likeness of a related page, chosen on the other 20 notes

Orbit uses 0.3.

| Cut-off | Precision | Recall | F1 | No suggestion |
| --- | --- | --- | --- | --- |
| 0.15 | 0.25 | 0.27 | 0.26 | 0.05 |
| 0.2 | 0.26 | 0.16 | 0.20 | 0.15 |
| 0.25 | 0.33 | 0.08 | 0.13 | 0.45 |
| 0.3 | 0.50 | 0.05 | 0.09 | 0.70 |
| 0.35 | 0.50 | 0.02 | 0.03 | 0.90 |
| 0.4 | 0.50 | 0.02 | 0.03 | 0.90 |

## Least share of the votes for a tag, chosen on the other 20 notes

Orbit uses 0.35.

| Cut-off | Precision | Recall | F1 | No suggestion |
| --- | --- | --- | --- | --- |
| 0.2 | 0.27 | 0.40 | 0.32 | 0.15 |
| 0.25 | 0.30 | 0.40 | 0.34 | 0.15 |
| 0.3 | 0.36 | 0.25 | 0.29 | 0.45 |
| 0.35 | 0.40 | 0.20 | 0.27 | 0.55 |
| 0.4 | 0.38 | 0.15 | 0.21 | 0.65 |
| 0.5 | 0.29 | 0.10 | 0.15 | 0.65 |
| 0.6 | 0.50 | 0.05 | 0.09 | 0.90 |

## Topics in the knowledge graph

Counted in pairs of notes that land in the same topic. All notes were used, both to choose the cut-off and to measure, so expect a little less.

Orbit uses 0.2.

| Cut-off | Precision | Recall | F1 | Notes in no topic |
| --- | --- | --- | --- | --- |
| 0.1 | 0.15 | 0.32 | 0.20 | 0.07 |
| 0.15 | 0.24 | 0.17 | 0.20 | 0.15 |
| 0.2 | 0.47 | 0.15 | 0.23 | 0.40 |
| 0.25 | 0.27 | 0.05 | 0.09 | 0.53 |
| 0.3 | 0.50 | 0.05 | 0.09 | 0.70 |
