import { randomBytes } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createStatementPassword, financePasswordHostname, mediaPasswordUsername, statementPasswordHostname } from "../worker/statementPassword";

const [group, output] = process.argv.slice(2);
if (group !== "statements" && group !== mediaPasswordUsername) throw new Error("Choose a dashboard password group.");
if (!output) throw new Error("Provide a private output filename outside the repository for the new passwords.");
const filename = resolve(output);
if (filename.startsWith(`${process.cwd()}/`)) throw new Error("Save passwords outside the repository.");
mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
if (`${realpathSync(dirname(filename))}/`.startsWith(`${realpathSync(process.cwd())}/`)) throw new Error("Save passwords outside the repository.");
const statements = group === "statements";
const secret = statements ? "STATEMENT_PASSWORD_USERS_JSON" : "FINANCE_MEDIA_PASSWORD_USERS_JSON";
const names = statements ? ["Ali M", "Alaa"] : [mediaPasswordUsername];
const users = names.map(username => ({ username, password: randomBytes(18).toString("base64url") }));
const credentials = Object.fromEntries(await Promise.all(users.map(async user => [user.username.toLowerCase(), await createStatementPassword(user.password)])));
const financeUrl = `https://${financePasswordHostname}/login`;
const contents = statements
  ? JSON.stringify({ loginUrls: [`https://${statementPasswordHostname}/login`, financeUrl], users }, null, 2)
  : `Finance Dashboard\n${financeUrl}\n\nUsername: ${users[0].username}\nPassword: ${users[0].password}`;
writeFileSync(filename, contents + "\n", { mode: 0o600, flag: "wx" });
const result = spawnSync("npx", ["wrangler", "secret", "put", secret], {
  input: JSON.stringify(credentials), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]
});
if (result.error || result.status !== 0) throw new Error(`Password hash upload failed. The private password file is preserved at ${filename}.`);
console.log(`Configured password hashes for ${names.join(" and ")}. Private password file: ${filename}`);
