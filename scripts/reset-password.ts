/**
 * For the owner of this Markavi, on the server: gives an account a new
 * random password and signs it out on every device. There is no email reset,
 * so this is the way back in after a forgotten password.
 *
 *   npm run reset-password -- you@example.com
 *
 * The new password is printed once; sign in with it and change it on the
 * Account page.
 */
import { randomBytes } from "node:crypto";
import { Accounts } from "@/backend/auth/accounts";
import { getDatabase } from "@/backend/db";

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error("Usage: npm run reset-password -- you@example.com");
    process.exitCode = 1;
    return;
  }
  const password = randomBytes(18).toString("base64url");
  await new Accounts(await getDatabase()).resetPassword(email, password);
  console.log(`New password for ${email.trim().toLowerCase()}: ${password}`);
  console.log("Every device of this account is signed out. Sign in, then change the password on the Account page.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
