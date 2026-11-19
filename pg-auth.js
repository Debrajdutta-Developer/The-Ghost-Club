import { findUserByEmailAndRole, findUserById, creditWelcomeCoins } from "./repositories/pg-user-repository.js";
import { verifyPassword, signToken } from "./auth.js";

async function loginByRole(email, password, role) {
  const user = await findUserByEmailAndRole(email, role);
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) return null;
  return { token: signToken(user), user };
}

export async function pgAdminLogin(email, password) {
  return loginByRole(email, password, "ADMIN");
}

export async function pgMemberLogin(email, password) {
  const user = await findUserByEmailAndRole(email, "MEMBER");
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) return null;
  const freshUser = await creditWelcomeCoins(user.id);
  return { token: signToken(freshUser), user: freshUser };
}

export async function pgUserByTokenUserId(id) {
  return findUserById(id);
}
