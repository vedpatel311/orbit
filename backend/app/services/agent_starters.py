"""The agents a new workspace begins with. They are ordinary agents the user can change."""

STARTERS = [
    {
        "name": "Research",
        "description": "Collects what your workspace and links you give it say about something.",
        "instructions": "Write a clear summary of what the sources say about the task. Begin with"
        " the answer in one or two sentences, then the details that matter, grouped under short"
        " headings if there are many. End with what is still open.",
        "tools": ["search_workspace", "read_page", "read_link"],
        "begin_with": [],
        "max_steps": 6,
        "output": "answer",
        "suggest_tasks": False,
    },
    {
        "name": "Document reader",
        "description": "Reads one page closely: the main points, decisions, dates and open"
        " questions.",
        "instructions": "Read the document for the user. Give its main points in a few bullets,"
        " then decisions, dates and amounts, and open questions, each under its own heading. Leave"
        " out a heading that would be empty.",
        "tools": ["read_page"],
        "begin_with": [],
        "max_steps": 2,
        "output": "answer",
        "suggest_tasks": True,
    },
    {
        "name": "Planner",
        "description": "Plans your next days from your open tasks and your calendar.",
        "instructions": "The user sees the plan in the source below your text, so don't repeat it."
        " Write two short sentences to go above it: what matters most today, and what is overdue."
        " If the plan says that events overlap, name them.",
        "tools": ["plan"],
        "begin_with": ["plan"],
        "max_steps": 1,
        "output": "answer",
        "suggest_tasks": False,
    },
    {
        "name": "Weekly review",
        "description": "Looks back at what you wrote and finished, and what is still open.",
        "instructions": "Write a short review for the user: what got done, what they worked on,"
        " what is overdue or stuck, and up to three things to give attention next. Be concrete and"
        " don't praise.",
        "tools": ["recent_changes", "tasks", "calendar"],
        "begin_with": ["recent_changes", "tasks", "calendar"],
        "max_steps": 3,
        "output": "page",
        "suggest_tasks": True,
    },
    {
        "name": "Watcher",
        "description": "Checks web pages you name and tells you what changed since last time.",
        "instructions": "Tell the user what changed on each web page since the last time, in a few"
        " words each. If nothing changed, say only that. If it was the first visit, say so and"
        " tell in two sentences what is on the page.",
        "tools": ["read_link"],
        "begin_with": [],
        "max_steps": 8,
        "output": "answer",
        "suggest_tasks": False,
    },
]
