"""Price rules for the graph-workflow fixture (test/integration/graph-workflow.test.ts)."""


def unit_price(sku: str) -> int:
    return 100 if sku.startswith("A") else 250


def total(sku: str, quantity: int) -> int:
    return unit_price(sku) * quantity
