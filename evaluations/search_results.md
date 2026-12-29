# Search results

Written by `search_eval.py`. 40 made-up notes, 60 questions, model `all-MiniLM-L6-v2`, on Darwin arm64.
The notes and questions were written for this test by Orbit's author, so real notes will give other numbers. They are useful for comparing ways of searching.

## On the 30 test questions

| Search | Questions | Found in first 5 | Rank (MRR) | Precision | Shows nothing when nothing fits | Median time |
| --- | --- | --- | --- | --- | --- | --- |
| Words only | same words | 1.00 | 1.00 | 0.74 |  | 0.3 ms |
| Words only | other words | 0.11 | 0.03 | 0.03 |  | 0.3 ms |
| Words only | no answer |  |  |  | 0.80 | 0.1 ms |
| Meaning only | same words | 1.00 | 0.93 | 0.69 |  | 5.1 ms |
| Meaning only | other words | 0.92 | 0.88 | 0.65 |  | 5.0 ms |
| Meaning only | no answer |  |  |  | 0.80 | 3.5 ms |
| Both (Orbit) | same words | 1.00 | 1.00 | 0.56 |  | 3.7 ms |
| Both (Orbit) | other words | 0.92 | 0.82 | 0.47 |  | 3.8 ms |
| Both (Orbit) | no answer |  |  |  | 0.80 | 4.7 ms |

Missed by Orbit: “who looked at the heating”.

Preparing a note takes 7 ms.

## Choosing the cut-off, on the other 30 questions

Passages less similar than this are left out. Orbit uses 0.25.

| Cut-off | Found | Rank (MRR) | Precision | Shows nothing when nothing fits |
| --- | --- | --- | --- | --- |
| 0.0 | 1.00 | 0.79 | 0.21 | 0.00 |
| 0.1 | 1.00 | 0.83 | 0.22 | 0.00 |
| 0.15 | 1.00 | 0.85 | 0.34 | 0.20 |
| 0.2 | 1.00 | 0.86 | 0.48 | 0.40 |
| 0.25 | 0.92 | 0.86 | 0.56 | 0.60 |
| 0.3 | 0.80 | 0.78 | 0.56 | 0.60 |
| 0.35 | 0.74 | 0.76 | 0.58 | 0.60 |
| 0.4 | 0.66 | 0.63 | 0.52 | 0.60 |
| 0.5 | 0.54 | 0.49 | 0.43 | 0.60 |
