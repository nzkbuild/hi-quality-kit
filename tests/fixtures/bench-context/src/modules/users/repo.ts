import { query } from "../../lib/db";
import type { Row } from "../../lib/db";

export type User = { id: number; email: string; plan: string };

const toUser = (row: Row): User => ({
  id: Number(row["id"]),
  email: String(row["email"]),
  plan: String(row["plan"]),
});

export const findUser = async (id: number): Promise<User | undefined> => {
  const rows = await query("SELECT id, email, plan FROM users WHERE id = $1", [id]);
  const row = rows[0];
  return row === undefined ? undefined : toUser(row);
};

export const createUser = async (email: string): Promise<User> => {
  const rows = await query("INSERT INTO users (email) VALUES ($1) RETURNING id, email, plan", [
    email,
  ]);
  return toUser(rows[0] ?? {});
};

export const setPlan = async (id: number, plan: string): Promise<void> => {
  await query("UPDATE users SET plan = $2 WHERE id = $1", [id, plan]);
};
