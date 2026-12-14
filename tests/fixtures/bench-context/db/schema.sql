-- Shopfront schema (Postgres).
CREATE TABLE users (
  id          SERIAL PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  plan        TEXT NOT NULL DEFAULT 'free',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id),
  total_cents INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'paid',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users (id),
  amount_cents INTEGER NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('charge', 'refund'))
);

-- One row per SKU: how many units can still be sold and how many are held by open orders.
CREATE TABLE stock_levels (
  sku         TEXT PRIMARY KEY,
  on_hand     INTEGER NOT NULL,
  reserved    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE backorders (
  id          SERIAL PRIMARY KEY,
  sku         TEXT NOT NULL,
  qty         INTEGER NOT NULL
);
