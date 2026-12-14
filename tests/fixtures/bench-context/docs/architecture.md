# Shopfront architecture

Five modules under `src/modules/`. Each owns its tables; other modules call its exported functions.

- **users**: accounts and plans (`users` table).
- **orders**: checkout, refunds, payment retries (`orders` table). Orchestrates the other modules.
- **billing**: charges, refunds, the ledger (`ledger_entries` table).
- **inventory**: stock reservation and backorders (`stock_levels`, `backorders` tables).
- **notify**: outgoing email.

## Flow of an order
1. `placeOrder` reserves stock, charges the customer, saves the order, sends a receipt.
2. A failed payment is retried by `retryPayment`.
3. `refundOrder` refunds the charge and releases the stock.

Amounts are integer cents everywhere. `src/lib/db.ts` is the only database access point.
