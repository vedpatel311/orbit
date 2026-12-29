# Orbit

*Everything revolves around you.*

Orbit is a private workspace that runs entirely on your own computer: nested pages with a block
editor, tasks, projects, a calendar, search, version history, backups, and an assistant that answers
from your own notes with a model on your computer. Agents look things up for you, and automations do things by themselves.

## Try it

**macOS or Linux.** You need Python 3.12 or 3.13 and Node.js 22 or newer
(on a Mac: `brew install python@3.12 node`).

```bash
git clone https://github.com/vedpatel311/orbit.git
cd orbit
./scripts/setup.sh    # once, and again after an update
./scripts/start.sh    # opens http://localhost:8765
```

**Any system with Docker, including Windows.** Nothing else to install.

```bash
git clone https://github.com/vedpatel311/orbit.git
cd orbit
docker compose up --build
```

Then open http://localhost:8765. Your data stays in a Docker volume called `orbit-data`.

**Updating:** `./scripts/stop.sh`, `git pull`, `./scripts/setup.sh`, `./scripts/start.sh`. A backup is
made before the database changes.

Either way you start with an empty workspace. Everything is installed inside the folder you cloned;
to remove Orbit, delete that folder and the data folder described below.

| Script | What it does |
| --- | --- |
| `scripts/stop.sh` | Stops Orbit |
| `scripts/health.sh` | Says whether Orbit is running |
| `scripts/backup.sh` | Saves a verified backup |
| `scripts/restore.sh <file>` | Restores a backup (stop Orbit first). Replaced data is kept aside |
| `scripts/login.sh on` | Starts Orbit when you log in to your Mac. Off unless you run this; `off` undoes it |
| `scripts/dev.sh` | Development servers, using a separate data folder |

**In the Dock:** open Orbit in Chrome and choose *Install Orbit* at the right of the address bar,
or in Safari choose *File > Add to Dock*. The app needs Orbit's local server, so run `start.sh`
first.

## AI, if you want it

Everything above works without AI. The assistant needs [Ollama](https://ollama.com):

1. Install Ollama and open it.
2. In Orbit, open *Settings > AI* and download the suggested model, about 4 GB. 16 GB of memory is
   comfortable.

*Ask* then answers from your pages, tasks, projects and calendar, with a link to each source. Small
models make mistakes, so check the sources. In a page, select text and press the wand to fix, shorten,
summarise or translate it, or to find action items. In the *Inbox*, drop in notes, links, PDFs,
pictures or CSV files, and Orbit suggests a title, a project and tasks. Nothing changes until you
accept it. LM Studio, llama.cpp and other servers on this computer that speak OpenAI's format work
too, except for reading pictures.

With the search model, a page also shows tags that fit and pages that may be related, with the reason.
*Knowledge* draws pages, projects and tags as a map: what you connected as solid lines, Orbit's
suggestions as dashed ones, and why. Orbit learns from the ones you accept and dismiss, once
there are at least 30 and only if that ranks better than before; *Settings > AI* shows the numbers. In a page's menu, *Find tasks with AI* lists what you still have
to do, and a big task can be broken into steps. How often all this is right is measured in
`evaluations/`.

**Agents** look things up in a few steps and write down what they found, with sources: research, a close
reading of one page, a plan for your days, a weekly review, and what changed on web pages you name. You
can change them or make your own, and choose what each may look at. They run on your computer, only
read while they work, and open only links you wrote yourself. Tasks they propose wait for your yes.

**Automations** do things at a set time, or when a page is edited, a task is added or completed,
something lands in the inbox, or a file or database row is added. They can run an agent, add a task, make a page or save a backup. Describe
one in words and check it before switching it on. They run while Orbit runs and the computer is awake;
a time that was missed is made up for once, or skipped, as you choose.

**Living pages** have a part that an agent rewrites on a schedule or when you ask. What you write
yourself stays, also inside that part, and the last refresh can be undone.

**Databases** are lists with the columns you choose, shown as a table, board, list or calendar, with
filters and sorting. Import and export CSV, or describe one in words and look it over before it is made.

**Canvas** is a free surface for cards, pages and images, with lines and frames between them. The model can
group cards, suggest connections, pull out key concepts or draw a mind map of a page. Any canvas can
become a page that keeps every word.

**Files** keeps everything you upload, once each, with folders, previews and links to pages and projects.
Text in PDF, Word, Excel, PowerPoint, CSV and text files can be searched and asked about. Scanned pages
can't be read yet.

Orbit opens a link in the inbox only when you press *Read this page*.

Search can also find notes that say the same thing in other words. Run `./scripts/setup.sh --ai`
(about 1 GB, not available in Docker), restart Orbit, and download the 90 MB search model in the
same settings.

Orbit only talks to model servers on this computer, so your notes never leave it.

## Your data

Everything is in `~/Library/Application Support/Orbit/` on a Mac and `~/.local/share/orbit/` on
Linux: `orbit.db`, `uploads/`, `backups/` and
`logs/`. Updating or reinstalling Orbit never touches it. To move to another Mac, copy a backup
over and restore it there.

Orbit saves a backup every day while it runs. *Settings* changes that to weekly or off. The last seven
are kept, and one a week for four weeks; backups you make yourself are never deleted. They are on the same
disk as your data, so copy one elsewhere now and then. Single pages export as Markdown or JSON from the page's menu.

Orbit only accepts connections from this computer and sends no usage data.

## Shortcuts

`⌘K` search and commands, `⌘J` new page, `⌘\` sidebar. In the editor, `/` inserts a block and
`@` links a page.

Tasks understand plain words: `Send draft friday 3h #work !high`, or `Water plants every monday`.

## Development

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design.

```bash
./scripts/dev.sh                                          # reloads on http://localhost:5173
cd backend && .venv/bin/python -m pytest && .venv/bin/ruff check .
cd frontend && npm test && npm run typecheck && npm run lint
cd frontend && npm run build && npx playwright test       # browser tests, with temporary data
```

[evaluations/](evaluations/search_results.md) measures how well search finds things, and how to repeat it.
[Speed](evaluations/speed_results.md) is measured with 5,000 pages and 5,000 tasks. The browser tests also
check every screen for accessibility, in light and dark.
