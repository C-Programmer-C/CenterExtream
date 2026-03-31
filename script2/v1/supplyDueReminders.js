import { loadDb, saveDb } from "./db.js";
import { pyrusFetch } from "./pyrus.js";

const CONFIGS = [
  {
    title: "Гарантийный ремонт",
    formId: 2413853,
    registerQuery: "steps=2",
    dueFieldId: 11,
  },
  {
    title: "Дефектовка",
    formId: 2413852,
    registerQuery: "steps=3",
    dueFieldId: 14,
  },
];

function dbKey(formId, taskId) {
  return `${formId}:${taskId}`;
}

function parseDateValue(value) {
  if (!value) return null;
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s) return null;
  if (s.length >= 10) return s.slice(0, 10);
  return null;
}

function extractDue(fields, dueFieldId) {
  if (!Array.isArray(fields)) return null;
  const f = fields.find((x) => x?.id === dueFieldId);
  return parseDateValue(f?.value);
}

function dateToUtcMs(dateStr) {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

function calcDaysUntil(dueStr, nowMs, dayMs) {
  const due = dateToUtcMs(dueStr);
  if (Number.isNaN(due)) return null;

  const now = new Date(nowMs);
  const nowUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diff = due - nowUtcMidnight;

  return Math.floor(diff / dayMs);
}

async function setCheckbox(taskId, checkboxFieldId) {
  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify({
      skip_notification: true,
      field_updates: [{ id: checkboxFieldId, value: "checked" }],
    }),
  });
}

async function sendReminder(taskId, text) {
  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify({
      text,
      skip_notification: false,
    }),
  });
}

async function processTask(db, cfg, task, nowMs, dayMs, taskKey) {
  const taskId = task?.id;
  const fields = Array.isArray(task?.fields) ? task.fields : [];
  const dueStr = extractDue(fields, cfg.dueFieldId);
  const label = `[V1] [${cfg.title}] #${taskId}`;

  const existing = db[taskKey];
  
  // Если дата не указана
  if (!dueStr) {
    if (existing) {
      delete db[taskKey];
      await saveDb(db);
      console.log(`${label}: даты нет → удалено из БД`);
    }
    return;
  }

  console.log(`${label}: дата ${dueStr}, осталось ${calcDaysUntil(dueStr, nowMs, dayMs)} дней`);

  // Если дата изменилась - обновляем и сбрасываем флаги
  if (existing && existing.dueStr !== dueStr) {
    db[taskKey] = { dueStr, sent3: false, sent1: false };
    await saveDb(db);
    console.log(`${label}: дата изменилась ${existing.dueStr} → ${dueStr}, флаги сброшены`);
  } else if (!existing) {
    db[taskKey] = { dueStr, sent3: false, sent1: false };
    await saveDb(db);
  }

  // Устанавливаем галку
  try {
    await setCheckbox(taskId, cfg.checkboxFieldId);
  } catch (e) {
    console.error(`${label}: ошибка галки #${cfg.checkboxFieldId}`);
  }

  const rec = db[taskKey];
  const daysLeft = calcDaysUntil(dueStr, nowMs, dayMs);

  if (daysLeft == null) {
    console.log(`${label}: ошибка расчета дней`);
    return;
  }

  // Уведомление за 3 дня
  if (daysLeft === 3 && !rec.sent3) {
    try {
      await sendReminder(taskId, `До ориентировочного срока поступления запчастей осталось три дня ⏳ Необходимо проверить отгрузку.`);
      rec.sent3 = true;
      await saveDb(db);
      console.log(`${label}: ✉ уведомление за 3 дня`);
    } catch (e) {
      console.error(`${label}: ошибка уведомления за 3 дня`);
    }
    return;
  }

  // Уведомление за 1 день
  if (daysLeft === 1 && !rec.sent1) {
    try {
      await sendReminder(taskId, `До ориентировочного срока поступления запчастей остался один день 🚨 Необходимо проверить отгрузку.`);
      rec.sent1 = true;
      await saveDb(db);
      console.log(`${label}: ✉ уведомление за 1 день`);
    } catch (e) {
      console.error(`${label}: ошибка уведомления за 1 день`);
    }
  }

  // Удаляем, когда срок прошёл
  if (daysLeft < 0) {
    delete db[taskKey];
    await saveDb(db);
    console.log(`${label}: срок прошёл → удалено из БД`);
  }
}

export async function runSupplyDueReminders({ limit = 200 } = {}) {
  const dayMsRaw = Number(process.env.DAY_MS || 24 * 60 * 60 * 1000);
  const dayMs = Number.isFinite(dayMsRaw) && dayMsRaw > 0 ? dayMsRaw : 24 * 60 * 60 * 1000;
  const nowRaw = process.env.NOW_MS != null && String(process.env.NOW_MS).trim() !== "" 
    ? Number(process.env.NOW_MS) 
    : Date.now();
  const nowMs = Number.isFinite(nowRaw) ? nowRaw : Date.now();

  const db = await loadDb();
  let processed = 0;
  let errors = 0;

  console.log(`[V1] ═══════════════════════════════════════════════════════════════`);
  console.log(`[V1] СКРИПТ 1 — legacy (с этапами и галками)`);
  console.log(`[V1] Время: ${new Date(nowMs).toISOString()} UTC`);
  console.log(`[V1] ═══════════════════════════════════════════════════════════════`);

  for (const cfg of CONFIGS) {
    console.log(`\n[V1] Форма: ${cfg.title} (ID: ${cfg.formId})`);

    try {
      const url = `/forms/${cfg.formId}/register?${cfg.registerQuery}`;
      console.log(`[V1] -> ${url}`);
      const res = await pyrusFetch(url, { method: "GET" });
      
      if (!res.ok) {
        const errText = await res.text();
        console.error(`[V1] ошибка API: ${res.status} ( ${errText} )`);
        errors++;
        continue;
      }

      const data = await res.json();
      const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
      const sliced = tasks.slice(0, limit);

      console.log(`[V1] получено ${sliced.length} задач`);

      for (const task of sliced) {
        const taskId = task?.id;
        if (!taskId) continue;

        const taskKey = dbKey(cfg.formId, taskId);
        
        try {
          await processTask(db, cfg, task, nowMs, dayMs, taskKey);
          processed++;
        } catch (e) {
          console.error(`[V1] ошибка обработки: ${e?.message}`);
          errors++;
        }
      }
    } catch (e) {
      console.error(`[V1] ошибка формы: ${e?.message}`);
      errors++;
    }
  }

  // Проверка БД - удаляем закрытые задачи
  const trackedKeys = Object.keys(db);
  for (const key of trackedKeys) {
    const [formIdStr, taskIdStr] = key.split(":");
    const formId = Number(formIdStr);
    const taskId = Number(taskIdStr);

    if (!Number.isFinite(formId) || !Number.isFinite(taskId)) {
      delete db[key];
      continue;
    }

    const cfg = CONFIGS.find(c => c.formId === formId);
    if (!cfg) {
      delete db[key];
      continue;
    }

    try {
      const taskRes = await pyrusFetch(`/tasks/${taskId}`, { method: "GET" });
      
      if (taskRes.status === 404 || taskRes.status === 403) {
        delete db[key];
        continue;
      }

      if (!taskRes.ok) continue;

      const full = await taskRes.json();
      if (full?.task?.is_closed) {
        delete db[key];
      }
    } catch (e) {
      // Игнорируем
    }
  }

  await saveDb(db);

  console.log(`\n[V1] ───────────────────────────────────────────────────────────────`);
  console.log(`[V1] обработано: ${processed}, ошибок: ${errors}`);
  console.log(`[V1] ───────────────────────────────────────────────────────────────`);

  return { processed, errors };
}