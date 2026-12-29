# Learning from accepted and dismissed connections

Written by `feedback_eval.py`. 237 pairs of made-up notes, of which 33 are on the same subject, model `all-MiniLM-L6-v2`, on Darwin arm64.
The answers are those of a pretend user and not of a person, and half of the notes have their subject as a tag, which makes the pattern easy to find. This shows that the learning works and when it stays out of the way, not how much it will help you.

The numbers are the share of pairs of one accepted and one dismissed suggestion that are ranked the right way round, among answers that the learning didn't see. 0.5 is guessing. Each row is the average of 200 random choices of what it saw.

| User | Answers seen | By likeness | With learning | Learning was used |
| --- | --- | --- | --- | --- |
| Accepts the same subject | 20 | 0.65 | 0.65 | 0% |
| Accepts the same subject | 30 | 0.65 | 0.65 | 1% |
| Accepts the same subject | 60 | 0.65 | 0.66 | 27% |
| Accepts the same subject | 120 | 0.65 | 0.67 | 48% |
| Answers by chance | 20 | 0.50 | 0.50 | 0% |
| Answers by chance | 30 | 0.50 | 0.50 | 0% |
| Answers by chance | 60 | 0.50 | 0.50 | 18% |
| Answers by chance | 120 | 0.49 | 0.49 | 16% |

Orbit needs 30 answers with at least 8 of each kind, and uses what it learned only if it is better by 0.05 than likeness and than guessing, on answers it held back. The margin was set after looking at results on these same pairs.
