import { query } from "../../lib/db";
import { reserveStock } from "./stock";

export const queueBackorder = async (sku: string, qty: number): Promise<void> => {
  await query("INSERT INTO backorders (sku, qty) VALUES ($1, $2)", [sku, qty]);
};

/** Retries every queued backorder once new units arrive; returns how many were filled. */
export const fulfilBackorders = async (sku: string): Promise<number> => {
  const queued = await query("SELECT id, qty FROM backorders WHERE sku = $1 ORDER BY id", [sku]);
  const results = await Promise.all(
    queued.map(async (row) => {
      if (!(await reserveStock(sku, Number(row["qty"])))) {
        return false;
      }
      await query("DELETE FROM backorders WHERE id = $1", [row["id"]]);
      return true;
    }),
  );
  return results.filter(Boolean).length;
};
