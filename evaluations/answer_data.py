# ruff: noqa: E501
"""Questions about the made-up notes in search_data.py, as a person would put them.

(question, spellings of which one must be in the answer, the note that says so). Without a note,
the workspace doesn't hold the answer and Orbit should say so; several of those come close to a
note on purpose.
"""

QUESTIONS = [
    ("What size do my passport photos need to be?", ["35"], "passport"),
    ("Where is the boiler's warranty card?", ["drawer"], "boiler"),
    ("How much do I want to put aside every month?", ["200"], "budget"),
    ("On which day do I do my long run?", ["sunday"], "running"),
    ("How hot should the oven be for my bread?", ["240"], "sourdough"),
    ("How many nights am I staying in Kyoto?", ["four", "4"], "japan"),
    ("Why was the database query slow?", ["index"], "postgres"),
    ("How long do login sessions last?", ["thirty", "30"], "auth"),
    ("How long was the site down in May?", ["forty", "40"], "outage"),
    ("What helps when a network memorises its training data?", ["dropout", "more data"], "overfit"),
    ("Why did the launch move?", ["translation"], "standup"),
    ("By when does Alder Foods want the new quote?", ["friday"], "client"),
    ("Am I allowed to have a cat in the flat?", ["permission"], "contract"),
    ("What am I allergic to?", ["birch"], "allergy"),
    ("Who told me to read Piranesi?", ["priya"], "books"),
    ("What did the other car insurer ask for?", ["365"], "car"),
    ("When do I have to file my taxes online?", ["31 jan", "january 31"], "taxes"),
    ("Where can I find the guest wifi password?", ["fridge"], "wifi"),
    ("What present are we giving mum?", ["watch"], "birthday"),
    ("What ISO do I use for photos of the stars?", ["3200"], "photo"),
    ("How much does my employer add to my pension?", ["five", "5"], "invest"),
    ("Which status code do we send when somebody hits the limit?", ["429"], "api"),
    ("What is the phone number of the dentist?", [], None),
    ("How much did the boiler repair cost?", [], None),
    ("Which hotel did I book in Osaka?", [], None),
    ("What is the wifi password upstairs?", [], None),
    ("Who won the match on Saturday?", [], None),
    ("What is the name of Ravi's daughter?", [], None),
    ("How much does the lemon cake cost?", [], None),
    ("When is my flight to Canada?", [], None),
    ("What did the vet say about the dog?", [], None),
    ("Which school did I go to?", [], None),
]  # fmt: skip
