# Speed with a large workspace

Written by `speed_eval.py`. 5,000 made-up pages of about 300 words, 5,000 tasks and 500 events, 155 MB, on Darwin arm64. 15 requests each, without the time the browser needs to draw.

| Request | Median | Slowest |
| --- | --- | --- |
| List of all pages (sidebar) | 116 ms | 122 ms |
| Open a page | 1 ms | 2 ms |
| Save a page | 2 ms | 2 ms |
| Search a common word | 16 ms | 110 ms |
| Search a few words | 13 ms | 14 ms |
| Tasks | 36 ms | 77 ms |
| What to do next | 154 ms | 182 ms |
| Projects | 4 ms | 8 ms |
| Six weeks of the calendar | 5 ms | 7 ms |
| Suggestions on a page | 75 ms | 116 ms |
| Knowledge map | 379 ms | 1530 ms |
