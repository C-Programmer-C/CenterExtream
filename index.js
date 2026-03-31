import dotenv from "dotenv";
import { runCenterExtr } from "./centerExtr.js";

dotenv.config({ path: new URL("./.env", import.meta.url) });

const limit = process.env.LIMIT ? Number(process.env.LIMIT) : 200;
const debugComments = process.env.DEBUG_COMMENTS === "true";
const pollMsRaw = process.env.POLL_MS ? Number(process.env.POLL_MS) : 15000;
const pollMs =
  Number.isFinite(pollMsRaw) && pollMsRaw >= 1000 ? pollMsRaw : 15000;

async function tick() {
  try {
    await runCenterExtr({ limit, debugComments });
  } catch (e) {
    console.error("[CenterExtr] tick error:", e);
  }
}

await tick();
setInterval(tick, pollMs);
console.log(`[CenterExtr] цикл запущен, интервал ${pollMs} мс`);
