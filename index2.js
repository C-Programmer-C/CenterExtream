import dotenv from "dotenv";
import { runSupplyDueReminders as runLegacy } from "./script2/v1/supplyDueReminders.js";
import { runSupplyDueReminders as runV2 } from "./script2/v2/supplyDueReminders.js";

dotenv.config({ path: new URL("./script2/v1/.env", import.meta.url) });

const limit = process.env.LIMIT ? Number(process.env.LIMIT) : 200;
const pollMsRaw = process.env.POLL_MS ? Number(process.env.POLL_MS) : 15000;
const pollMs =
  Number.isFinite(pollMsRaw) && pollMsRaw >= 1000 ? pollMsRaw : 15000;

async function tick() {
  try {
    console.log("[SupplyDue] Запуск legacy...");
    const statsLegacy = await runLegacy({ limit });
    console.log(`[SupplyDue] ${new Date().toISOString()} сводка legacy:`, statsLegacy);

    console.log("[SupplyDue] Запуск v2...");
    const statsV2 = await runV2({ limit });
    console.log(`[SupplyDue] ${new Date().toISOString()} сводка v2:`, statsV2);
  } catch (e) {
    const msg = e?.message || String(e);
    console.error(
      `[SupplyDue] ❌ тик не выполнен (часто: Pyrus 500 при выдаче токена, сеть, неверный LOGIN/SECURITY_KEY): ${msg}`
    );
    if (e?.stack) console.error(e.stack);
  }
}

await tick();
setInterval(tick, pollMs);
console.log(`[SupplyDue] цикл запущен, интервал ${pollMs} мс`);
