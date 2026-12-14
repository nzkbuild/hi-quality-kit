import { refundCharge } from "../billing/charge";
import { releaseStock } from "../inventory/stock";
import { sendReceipt } from "../notify/mailer";
import { findUser } from "../users/repo";
import { getOrder, markRefunded } from "./repo";

export const refundOrder = async (orderId: number, skus: Record<string, number>): Promise<void> => {
  const order = await getOrder(orderId);
  if (order === undefined || order.status === "refunded") {
    throw new Error(`order ${orderId} cannot be refunded`);
  }
  await refundCharge(order.userId, order.totalCents);
  await Promise.all(Object.entries(skus).map(async ([sku, qty]) => releaseStock(sku, qty)));
  await markRefunded(orderId);
  const user = await findUser(order.userId);
  if (user !== undefined) {
    await sendReceipt(user.email, orderId, -order.totalCents);
  }
};
