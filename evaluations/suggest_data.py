"""The subjects of the made-up notes, as a person would tag them. Written before measuring."""

SUBJECTS = {
    "home": ["boiler", "contract", "wifi", "move", "garden"],
    "money": ["budget", "car", "taxes", "invest"],
    "health": ["dentist", "allergy", "sleep", "running"],
    "cooking": ["sourdough", "curry"],
    "travel": ["passport", "japan", "camping"],
    "software": ["postgres", "deploy", "auth", "outage", "api", "cache"],
    "machine learning": ["gradient", "overfit", "stats"],
    "work": ["review", "interview", "standup", "client"],
    "hobbies": ["guitar", "photo", "novel", "books"],
    "study": ["climate", "rome", "spanish"],
}
# These have no second note on their subject, so nothing should be suggested for them.
ALONE = ["bike", "birthday"]
