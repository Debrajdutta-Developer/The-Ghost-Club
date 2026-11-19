import { findUserByEmailAndRole, findUserById } from "./repositories/pg-user-repository.js";
import { verifyPassword, signToken } from "./auth.js";

export async function pgAdminLogin(email,password){
 const user=await findUserByEmailAndRole(email,"ADMIN");
 if(!user||!user.password_hash||!verifyPassword(password,user.password_hash))return null;
 return {token:signToken(user),user};
}

export async function pgUserByTokenUserId(id){return findUserById(id);}