# Finding tasks in a page

Written by `task_eval.py`. 14 made-up pages, model `qwen3.5:4b`, on Darwin arm64. The wording of the instructions was chosen on the tuning half. There are few pages, so one mistake moves the numbers a lot.

| Pages | Precision | Recall | F1 | Median time |
| --- | --- | --- | --- | --- |
| tuning, 7 | 1.00 | 0.88 | 0.93 | 1.8 s |
| test, 7 | 1.00 | 1.00 | 1.00 | 1.8 s |

Mistakes on the test half:

None.
