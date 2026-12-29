from sqlalchemy.orm import Session

from app.models import Setting
from app.schemas.core import Preferences

KEY = "preferences"


def load(db: Session) -> Preferences:
    row = db.get(Setting, KEY)
    return Preferences.model_validate(row.value if row else {})


def update(db: Session, changes: dict) -> Preferences:
    merged = Preferences.model_validate({**load(db).model_dump(mode="json"), **changes})
    row = db.get(Setting, KEY)
    if row:
        row.value = merged.model_dump(mode="json")
    else:
        db.add(Setting(key=KEY, value=merged.model_dump(mode="json")))
    db.commit()
    return merged
