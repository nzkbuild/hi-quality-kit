import { chargeCustomer } from "../billing/charge";
import { findUser, setPlan } from "./repo";

const PRICES: Record<string, number> = { free: 0, pro: 1900 };

/** Bills the monthly price of the user's plan. */
export const renewPlan = async (userId: number): Promise<number> => {
  const user = await findUser(userId);
  if (user === undefined) {
    throw new Error(`no user ${userId}`);
  }
  const price = PRICES[user.plan] ?? 0;
  if (price > 0) {
    await chargeCustomer(userId, price);
  }
  return price;
};

export const upgradeToPro = async (userId: number): Promise<void> => {
  await setPlan(userId, "pro");
  await renewPlan(userId);
};
