"""Order handling for the graph-workflow fixture."""

from src.inventory.pricing import total


class Order:
    def __init__(self, sku: str, quantity: int) -> None:
        self.sku = sku
        self.quantity = quantity

    def amount(self) -> int:
        return total(self.sku, self.quantity)
