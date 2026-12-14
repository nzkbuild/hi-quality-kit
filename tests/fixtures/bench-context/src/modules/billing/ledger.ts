import { query } from "../../lib/db";

export type EntryKind = "charge" | "refund";

export const recordEntry = async (
  customerId: number,
  amountCents: number,
  kind: EntryKind,
): Promise<void> => {
  await query("INSERT INTO ledger_entries (customer_id, amount_cents, kind) VALUES ($1, $2, $3)", [
    customerId,
    amountCents,
    kind,
  ]);
};

export const getBalance = async (customerId: number): Promise<number> => {
  const rows = await query(
    "SELECT COALESCE(SUM(CASE kind WHEN 'charge' THEN amount_cents ELSE -amount_cents END), 0) AS balance FROM ledger_entries WHERE customer_id = $1",
    [customerId],
  );
  return Number(rows[0]?.["balance"] ?? 0);
};
