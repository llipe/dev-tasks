-- Graph-workflow fixture schema: proves the [sql] extra parses SQL files.
CREATE TABLE products (
  sku TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL REFERENCES products (sku),
  quantity INTEGER NOT NULL
);

CREATE VIEW order_totals AS
  SELECT o.id, p.name, o.quantity FROM orders o JOIN products p ON p.sku = o.sku;
