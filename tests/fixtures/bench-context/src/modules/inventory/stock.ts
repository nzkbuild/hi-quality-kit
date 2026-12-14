import { query } from "../../lib/db";

export const reserveStock = async (sku: string, qty: number): Promise<boolean> => {
  const rows = await query(
    "UPDATE stock_levels SET reserved = reserved + $2 WHERE sku = $1 AND on_hand - reserved >= $2 RETURNING sku",
    [sku, qty],
  );
  return rows.length > 0;
};

export const releaseStock = async (sku: string, qty: number): Promise<void> => {
  await query("UPDATE stock_levels SET reserved = reserved - $2 WHERE sku = $1", [sku, qty]);
};

export const availableUnits = async (sku: string): Promise<number> => {
  const rows = await query("SELECT on_hand - reserved AS free FROM stock_levels WHERE sku = $1", [
    sku,
  ]);
  return Number(rows[0]?.["free"] ?? 0);
};
