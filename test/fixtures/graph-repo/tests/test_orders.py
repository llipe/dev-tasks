"""Excluded from the graph by the default .graphifyignore (**/tests/**)."""

from src.inventory.orders import Order


def test_amount() -> None:
    assert Order("A1", 2).amount() == 200
