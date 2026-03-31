import dotenv from "dotenv";
import { runAutoCompletion } from "./auto_completion.js";

dotenv.config({ path: new URL("./.env", import.meta.url) });

const limit = process.env.LIMIT ? Number(process.env.LIMIT) : 200;
const pollMsRaw = process.env.POLL_MS ? Number(process.env.POLL_MS) : 5000;
const pollMs = Number.isFinite(pollMsRaw) && pollMsRaw >= 1000 ? pollMsRaw : 5000;

async function tick() {
  try {
    await runAutoCompletion({ limit });
  } catch (e) {
    console.error("[auto_completion] tick error:", e);
  }
}

await tick();
setInterval(tick, pollMs);
console.log(`[auto_completion] цикл запущен, интервал ${pollMs} мс`);
