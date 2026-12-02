// Adds a fresh Altana session key (AGENT_SESSION_PRIVATE_KEY) to agent/.env.mainnet. Prints the address only.
// Needed after a revoke: Altana's KeyStore never re-registers a revoked key.
import { readFileSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";

const file = new URL("../.env.mainnet", import.meta.url);
let env = readFileSync(file, "utf8");
const key = generatePrivateKey();
const line = `# Altana session key (rotated ${new Date().toISOString().slice(0, 10)}): ${privateKeyToAddress(key)}\nAGENT_SESSION_PRIVATE_KEY=${key}`;
env = /^AGENT_SESSION_PRIVATE_KEY=.*$/m.test(env)
  ? env.replace(/^# Altana session key.*\n?^AGENT_SESSION_PRIVATE_KEY=.*$/m, line).replace(/^AGENT_SESSION_PRIVATE_KEY=.*$/m, line.split("\n")[1])
  : env.replace(/^(CLIENT_PRIVATE_KEY=.*)$/m, `$1\n${line}`);
writeFileSync(file, env, { mode: 0o600 });
console.log("session key", privateKeyToAddress(key));
