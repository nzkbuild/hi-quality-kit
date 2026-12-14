import { chargeCustomer } from "../billing/charge";
import { reserveStock } from "../inventory/stock";
import { sendReceipt } from "../notify/mailer";
import { findUser } from "../users/repo";
import { saveOrder } from "./repo";
import type { Order } from "./repo";

export type Item = { sku: string; qty: number; unitCents: number };

export const placeOrder = async (userId: number, items: Item[]): Promise<Order> => {
  const user = await findUser(userId);
  if (user === undefined) {
    throw new Error(`no user ${userId}`);
  }
  const reserved = await Promise.all(items.map(async (item) => reserveStock(item.sku, item.qty)));
  const missing = items.find((_, i) => reserved[i] !== true);
  if (missing !== undefined) {
    throw new Error(`out of stock: ${missing.sku}`);
  }
  const total = items.reduce((sum, item) => sum + item.qty * item.unitCents, 0);
  await chargeCustomer(userId, total);
  const order = await saveOrder(userId, total);
  await sendReceipt(user.email, order.id, total);
  return order;
};
