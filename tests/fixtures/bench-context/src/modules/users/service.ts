import { sendWelcome } from "../notify/mailer";
import { createUser } from "./repo";
import type { User } from "./repo";

export const registerUser = async (email: string): Promise<User> => {
  if (!email.includes("@")) {
    throw new Error(`invalid email: ${email}`);
  }
  const user = await createUser(email);
  await sendWelcome(user.email);
  return user;
};
