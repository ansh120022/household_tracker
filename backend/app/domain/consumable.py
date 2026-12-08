from __future__ import annotations

from datetime import date

from .enums import Period, Status
from .householdItem import HouseholdItem


class Consumable(HouseholdItem):
    def __init__(
        self,
        name: str,
        period: Period | None,
        status: Status = Status.FULL,
        id: str | None = None,
        image: str | None = None,
        last_restocked: date | None = None,
    ) -> None:
        super().__init__(name, period, id)
        self.status = status
        self.image = image
        self.last_restocked = last_restocked or date.today()

    @property
    def needs_restock(self) -> bool:
        return self.status in (Status.LOW, Status.EMPTY) or (
            self.period is not None
            and (date.today() - self.last_restocked).days >= self.period.days
        )
