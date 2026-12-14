import { chargeCustomer } from "../billing/charge";
import { getOrder } from "./repo";

/** Charges again an order whose first payment was declined; gives up after three tries. */
export const retryPayment = async (orderId: number, attempt = 1): Promise<boolean> => {
  const order = await getOrder(orderId);
  if (order === undefined) {
    return false;
  }
  try {
    await chargeCustomer(order.userId, order.totalCents);
    return true;
  } catch {
    return attempt < 3 ? retryPayment(orderId, attempt + 1) : false;
  }
};
