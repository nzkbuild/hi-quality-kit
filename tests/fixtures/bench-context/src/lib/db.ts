export type Row = Record<string, unknown>;

const store = {
  users: [] as Row[],
  orders: [] as Row[],
  ledger: [] as Row[],
  stock: [] as Row[],
  backorders: [] as Row[],
};
let nextId = 1;

const free = (r: Row): number => Number(r["on_hand"]) - Number(r["reserved"]);

const updateWhere = (rows: Row[], key: string, value: unknown, patch: (r: Row) => Row): void => {
  for (const r of rows) {
    if (r[key] === value) {
      Object.assign(r, patch(r));
    }
  }
};

type Handler = (p: unknown[]) => Row[];

/** Statements the modules issue, matched by SQL prefix. */
const handlers: Array<[string, Handler]> = [
  [
    "INSERT INTO users",
    ([email]) => {
      const row = { id: nextId++, email, plan: "free" };
      store.users.push(row);
      return [row];
    },
  ],
  ["SELECT id, email, plan FROM users", ([id]) => store.users.filter((r) => r["id"] === id)],
  [
    "UPDATE users SET plan",
    ([id, plan]) => {
      updateWhere(store.users, "id", id, () => ({ plan }));
      return [];
    },
  ],
  [
    "INSERT INTO orders",
    ([userId, total]) => {
      const row = { id: nextId++, user_id: userId, total_cents: total, status: "paid" };
      store.orders.push(row);
      return [row];
    },
  ],
  [
    "SELECT id, user_id, total_cents, status FROM orders",
    ([id]) => store.orders.filter((r) => r["id"] === id),
  ],
  [
    "UPDATE orders SET status",
    ([id]) => {
      updateWhere(store.orders, "id", id, () => ({ status: "refunded" }));
      return [];
    },
  ],
  [
    "INSERT INTO ledger_entries",
    ([customer, amount, kind]) => {
      store.ledger.push({ customer_id: customer, amount_cents: amount, kind });
      return [];
    },
  ],
  [
    "SELECT COALESCE(SUM",
    ([customer]) => {
      let balance = 0;
      for (const r of store.ledger) {
        if (r["customer_id"] === customer) {
          balance += (r["kind"] === "charge" ? 1 : -1) * Number(r["amount_cents"]);
        }
      }
      return [{ balance }];
    },
  ],
  [
    "UPDATE stock_levels SET reserved = reserved +",
    ([sku, qty]) => {
      const hit = store.stock.filter((r) => r["sku"] === sku && free(r) >= Number(qty));
      for (const r of hit) {
        Object.assign(r, { reserved: Number(r["reserved"]) + Number(qty) });
      }
      return hit.map((r) => ({ sku: r["sku"] }));
    },
  ],
  [
    "UPDATE stock_levels SET reserved = reserved -",
    ([sku, qty]) => {
      updateWhere(store.stock, "sku", sku, (r) => ({
        reserved: Number(r["reserved"]) - Number(qty),
      }));
      return [];
    },
  ],
  [
    "SELECT on_hand - reserved AS free",
    ([sku]) => store.stock.filter((r) => r["sku"] === sku).map((r) => ({ free: free(r) })),
  ],
  [
    "INSERT INTO backorders",
    ([sku, qty]) => {
      store.backorders.push({ id: nextId++, sku, qty });
      return [];
    },
  ],
  ["SELECT id, qty FROM backorders", ([sku]) => store.backorders.filter((r) => r["sku"] === sku)],
  [
    "DELETE FROM backorders",
    ([id]) => {
      store.backorders = store.backorders.filter((r) => r["id"] !== id);
      return [];
    },
  ],
];

/** In-memory stand-in for the Postgres client; the only place SQL leaves the process. */
export const query = async (sql: string, params: unknown[] = []): Promise<Row[]> => {
  await Promise.resolve();
  const handler = handlers.find(([prefix]) => sql.startsWith(prefix));
  if (handler === undefined) {
    throw new Error(`unsupported sql: ${sql}`);
  }
  return handler[1](params);
};
