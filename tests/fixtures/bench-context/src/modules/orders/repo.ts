import { query } from "../../lib/db";

export type Order = { id: number; userId: number; totalCents: number; status: string };

export const saveOrder = async (userId: number, totalCents: number): Promise<Order> => {
  const rows = await query(
    "INSERT INTO orders (user_id, total_cents) VALUES ($1, $2) RETURNING id, user_id, total_cents, status",
    [userId, totalCents],
  );
  const row = rows[0] ?? {};
  return {
    id: Number(row["id"]),
    userId,
    totalCents,
    status: String(row["status"]),
  };
};

export const getOrder = async (id: number): Promise<Order | undefined> => {
  const rows = await query("SELECT id, user_id, total_cents, status FROM orders WHERE id = $1", [
    id,
  ]);
  const row = rows[0];
  return row === undefined
    ? undefined
    : {
        id,
        userId: Number(row["user_id"]),
        totalCents: Number(row["total_cents"]),
        status: String(row["status"]),
      };
};

export const markRefunded = async (id: number): Promise<void> => {
  await query("UPDATE orders SET status = 'refunded' WHERE id = $1", [id]);
};
