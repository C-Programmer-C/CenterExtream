import { promises as fs } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.join(__dirname, "centerextr-db.json");

export async function loadDb() {
  try {
    const raw = await fs.readFile(DB_PATH, "utf-8");
    if (!raw || !raw.trim()) {
      return {};
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      if (e instanceof SyntaxError) {
        console.warn(`[CenterExtr] loadDb: invalid JSON in ${DB_PATH}, resetting in-memory db (error: ${e.message})`);
        return {};
      }
      throw e;
    }

    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    return parsed;
  } catch (e) {
    if (e && e.code === "ENOENT") return {};
    throw e;
  }
}

export async function saveDb(db) {
  await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf-8");
}

