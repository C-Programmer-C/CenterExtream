import dotenv from "dotenv";
import { runSupplyDueReminders } from "./v1/supplyDueReminders.js";

dotenv.config({ path: new URL("./v1/.env", import.meta.url) });

const limit = process.env.LIMIT ? Number(process.env.LIMIT) : 200;
const pollMsRaw = process.env.POLL_MS ? Number(process.env.POLL_MS) : 15000;
const pollMs =
  Number.isFinite(pollMsRaw) && pollMsRaw >= 1000 ? pollMsRaw : 15000;

async function tick() {
  try {
    const stats = await runSupplyDueReminders({ limit });
    console.log(`[SupplyDue] ${new Date().toISOString()} сводка:`, stats);
  } catch (e) {
    const msg = e?.message || String(e);
    console.error(
      `[SupplyDue] ❌ тик не выполнен (часто: Pyrus 500 при выдаче токена, сеть, неверный LOGIN/SECURITY_KEY): ${msg}`
    );
    if (e?.stack) console.error(e.stack);
  }
}

async function main() {
  console.log("[SupplyDue] Запуск legacy скрипта...");
  await tick();

  setTimeout(main, pollMs);
}

main();