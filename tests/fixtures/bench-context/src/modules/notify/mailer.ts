export type Mail = { to: string; subject: string; body: string };

/** In-memory outbox standing in for the mail provider. */
export const outbox: Mail[] = [];

const send = async (to: string, subject: string, body: string): Promise<void> => {
  await Promise.resolve();
  outbox.push({ to, subject, body });
};

export const sendWelcome = async (email: string): Promise<void> => {
  await send(email, "Welcome to Shopfront", "Your account is ready.");
};

export const sendReceipt = async (email: string, orderId: number, cents: number): Promise<void> => {
  await send(email, `Receipt for order ${orderId}`, `Total: ${(cents / 100).toFixed(2)}`);
};
