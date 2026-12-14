import { recordEntry } from "./ledger";

const gateway = async (path: string, body: object): Promise<{ ok: boolean }> => {
  const response = await fetch(`https://pay.example.test/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { ok: response.ok };
};

export const chargeCustomer = async (customerId: number, cents: number): Promise<void> => {
  if (cents <= 0) {
    throw new Error("charge must be positive");
  }
  const result = await gateway("charge", { customerId, cents });
  if (!result.ok) {
    throw new Error("payment declined");
  }
  await recordEntry(customerId, cents, "charge");
};

export const refundCharge = async (customerId: number, cents: number): Promise<void> => {
  const result = await gateway("refund", { customerId, cents });
  if (!result.ok) {
    throw new Error("refund rejected");
  }
  await recordEntry(customerId, cents, "refund");
};
