import { loadDb, saveDb } from "./db.js";
import { pyrusFetch } from "./pyrus.js";

const FORM_ID = 2413853;
const REGISTER_FILTER_FIELD_ID = 12;

const DATE_FIELD_ID = 3;

const LIST_GREEN_ID = 2414344;
const LIST_YELLOW_ID = 2414345;
const LIST_RED_ID = 2414346;

const NOTIFY_PERSON_ID = 1239558;
const NOTIFY_PERSON_NAME = "Кулябин Сергей";

function parseDateValue(value) {
  if (!value) return null;
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s) return null;
  if (s.length >= 10) return s.slice(0, 10);
  return null;
}

function dateToUtcMs(dateStr) {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

function clampNonNegative(n) {
  return n < 0 ? 0 : n;
}

function calcDaysPassed(dateStr, nowMs, dayMs) {
  const dt = dateToUtcMs(dateStr);
  if (Number.isNaN(dt)) return null;
  const diffMs = nowMs - dt;
  return clampNonNegative(Math.floor(diffMs / dayMs));
}

function getTargetListId(daysPassed, { greenMaxDays = 20, yellowMaxDays = 30 } = {}) {
  if (daysPassed == null) return null;
  if (daysPassed < greenMaxDays) return LIST_GREEN_ID;
  if (daysPassed <= yellowMaxDays) return LIST_YELLOW_ID;
  return LIST_RED_ID;
}

function getRemovedListIds(targetListId) {
  const all = [LIST_GREEN_ID, LIST_YELLOW_ID, LIST_RED_ID];
  return all.filter((id) => id !== targetListId);
}

function getListNameById(listId) {
  if (listId === LIST_GREEN_ID) return "зеленый";
  if (listId === LIST_YELLOW_ID) return "желтый";
  if (listId === LIST_RED_ID) return "красный";
  return String(listId);
}

function isWorkingHour(dateMs) {
  const date = new Date(dateMs);
  // Переводим в UTC+4
  const offset = 4 * 60 * 60 * 1000;
  const localDate = new Date(date.getTime() + offset);
  const hours = localDate.getUTCHours();
  
  // Рабочее время: с 9:00 до 18:00
  return hours >= 9 && hours < 18;
}

function isMonday1000UTC4(dateMs) {
  const date = new Date(dateMs);
  // Переводим в UTC+4
  const offset = 4 * 60 * 60 * 1000;
  const localDate = new Date(date.getTime() + offset);
  const dayOfWeek = localDate.getUTCDay(); // 0 = воскресенье, 1 = понедельник
  const hours = localDate.getUTCHours();
  
  return dayOfWeek === 1 && hours === 10; // понедельник в 10:00 UTC+4
}

function shouldSendRedNotification(redNotifiedAt, nowMs) {
  const lastNotifiedMs = redNotifiedAt ?? 0;
  const isFirstNotification = lastNotifiedMs === 0;
  
  if (isFirstNotification) {
    // Первое уведомление - проверяем рабочее время
    return isWorkingHour(nowMs);
  } else {
    // Повторное - раз в неделю по понедельникам в 10:00 UTC+4
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const weekPassed = nowMs - lastNotifiedMs >= weekMs;
    
    if (!weekPassed) {
      return false;
    }
    
    return isMonday1000UTC4(nowMs);
  }
}

async function moveTaskToList(taskId, targetListId, { subscribers_removed } = {}) {
  const removed_list_ids = getRemovedListIds(targetListId);
  const added_list_ids = [targetListId];

  const body = {
    skip_notification: true,
    added_list_ids,
    removed_list_ids,
  };
  if (Array.isArray(subscribers_removed) && subscribers_removed.length > 0) {
    body.subscribers_removed = subscribers_removed;
  }

  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function removeTaskFromAllLists(taskId) {
  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify({
      skip_notification: true,
      removed_list_ids: [LIST_GREEN_ID, LIST_YELLOW_ID, LIST_RED_ID],
    }),
  });
}

async function sendRedNotification(taskId) {
  const formatted_text = `<span data-personid="${NOTIFY_PERSON_ID}" data-type="user-mention">${NOTIFY_PERSON_NAME}</span>, напоминаю, что с момента даты приемки прошло более 30 дней!`;

  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify({
      formatted_text,
      subscribers_added: [{ id: NOTIFY_PERSON_ID }],
    }),
  });
}

async function addDebugComment(taskId, text) {
  return pyrusFetch(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: JSON.stringify({
      skip_notification: true,
      text,
    }),
  });
}

function extractDateFromFields(fields) {
  // Если установлена TEST_DATE_OVERRIDE, возвращаем тестовую дату
  if (process.env.TEST_DATE_OVERRIDE) {
    const testDate = parseDateValue(process.env.TEST_DATE_OVERRIDE);
    if (testDate) return testDate;
  }
  const dateField = Array.isArray(fields) ? fields.find((f) => f?.id === DATE_FIELD_ID) : null;
  return parseDateValue(dateField?.value);
}

async function reconcileTaskLists(taskId, dateStr, db, { nowMs, dayMs, debugComments, notifyCooldownMs, greenMaxDays, yellowMaxDays }) {
  const existing = db[String(taskId)];

  console.log(`[CenterExtr] Задача #${taskId}: текущая дата приемки ${dateStr || "пустая"}, в базе ${existing ? existing.dateStr : "нет"}`);

  if (existing && dateStr && existing.dateStr !== dateStr) {
    // Обновляем дату приемки в локальной БД сразу после получения задачи
    db[String(taskId)] = {
      ...existing,
      dateStr,
      updatedAt: new Date().toISOString(),
    };
    await saveDb(db);
    console.log(`[CenterExtr] ${new Date().toISOString()} | Задача #${taskId}: дата приемки изменилась (самая свежая из API) ${existing.dateStr} → ${dateStr}`);
    if (debugComments) {
      await addDebugComment(taskId, `Дата приемки обновлена: ${existing.dateStr} → ${dateStr}`);
    }
  }

  if (!dateStr) {
    if (existing) {
      await removeTaskFromAllLists(taskId).catch(() => {});
      delete db[String(taskId)];
      await saveDb(db);
      console.log(`[CenterExtr] Задача #${taskId}: дата пустая — удалена из базы и снята с списков`);
      if (debugComments) {
        await addDebugComment(taskId, "Дата приемки пустая — задача удалена из базы и снята с списков.");
      }
    }
    return { ok: true, action: "no_date" };
  }

  const daysPassed = calcDaysPassed(dateStr, nowMs, dayMs);
  if (daysPassed == null) {
    console.log(`[CenterExtr] Задача #${taskId}: не смог посчитать дни для даты ${dateStr}`);
    return { ok: false, action: "bad_date" };
  }

  const targetListId = getTargetListId(daysPassed, { greenMaxDays, yellowMaxDays });
  if (!targetListId) {
    console.log(`[CenterExtr] Задача #${taskId}: не определился целевой список | дней=${daysPassed}`);
    return { ok: false, action: "no_target" };
  }

  if (targetListId === LIST_RED_ID) {
    const moveRes = await moveTaskToList(taskId, targetListId);
    if (!moveRes.ok) {
      const errText = await moveRes.text();
      console.log(`[CenterExtr] Задача #${taskId}: ошибка перемещения в красный:\n${errText}`);
      return { ok: false, action: "move_error" };
    }

    console.log(
      `[CenterExtr] Задача #${taskId}: ⚠️ КРАСНЫЙ СПИСОК | прошло ${daysPassed} дней [> ${yellowMaxDays}] | дата=${dateStr}`
    );

    // Проверяем, нужно ли отправлять уведомление
    if (!shouldSendRedNotification(existing?.redNotifiedAt, nowMs)) {
      console.log(`[CenterExtr] Задача #${taskId}: уведомление отложено (неправильное время или cooldown)`);
      db[String(taskId)] = {
        dateStr,
        targetListId,
        redNotifiedAt: existing?.redNotifiedAt ?? 0,
        updatedAt: new Date().toISOString(),
      };
      await saveDb(db);
      return { ok: true, action: "red_cooldown" };
    }

    if (debugComments) {
      await addDebugComment(taskId, "Задача была перемещена успешно в красный список!");
    }

    const notifyRes = await sendRedNotification(taskId);
    if (!notifyRes.ok) {
      console.log(
        `[CenterExtr] Задача #${taskId}: ошибка уведомления:\n${await notifyRes.text()}`
      );
      return { ok: false, action: "notify_error" };
    }

    db[String(taskId)] = {
      dateStr,
      targetListId,
      redNotifiedAt: nowMs,
      updatedAt: new Date().toISOString(),
    };
    await saveDb(db);
    console.log(`[CenterExtr] Задача #${taskId}: ✅ Уведомление отправлено, повтор раз в неделю по понедельникам в 10:00 UTC+4`);
    if (debugComments) {
      await addDebugComment(taskId, "Задача достигла красного списка — уведомление отправлено, повтор раз в неделю.");
    }
    return { ok: true, action: "red" };
  }

  if (existing && existing.targetListId === targetListId) {
    if (existing.dateStr !== dateStr) {
      // Дата приемки изменилась, сохраняем новую в базе, но список остаётся прежним
      db[String(taskId)] = {
        dateStr,
        targetListId,
        redNotifiedAt: existing.redNotifiedAt,
        updatedAt: new Date().toISOString(),
      };
      await saveDb(db);
      console.log(`[CenterExtr] ${new Date().toISOString()} | Задача #${taskId}: дата приемки изменилась: ${existing.dateStr} → ${dateStr}, список: ${getListNameById(targetListId)}`);
      if (debugComments) {
        await addDebugComment(taskId, `Дата приемки обновлена: ${existing.dateStr} → ${dateStr}`);
      }
      return { ok: true, action: "date_changed" };
    }
    console.log(`[CenterExtr] ${new Date().toISOString()} | Задача #${taskId}: без изменений; дата ${dateStr}; список ${getListNameById(targetListId)}`);
    return { ok: true, action: "unchanged" };
  }

  const fromRed = existing?.targetListId === LIST_RED_ID;
  const moveRes = await moveTaskToList(
    taskId,
    targetListId,
    fromRed ? { subscribers_removed: [{ id: NOTIFY_PERSON_ID }] } : {}
  );
  const fromName = existing ? getListNameById(existing.targetListId) : "—";
  console.log(`[CenterExtr] ${new Date().toISOString()} | Задача #${taskId}: перемещение из ${fromName} в ${getListNameById(targetListId)}; дата=${dateStr}${fromRed ? "; наблюдатель снят" : ""}`);
  const targetName = getListNameById(targetListId);
  const daysInfo = targetListId === LIST_GREEN_ID
    ? `[< ${greenMaxDays}]`
    : targetListId === LIST_YELLOW_ID
      ? `[${greenMaxDays}..${yellowMaxDays}]`
      : `[> ${yellowMaxDays}]`;
  console.log(
    `[CenterExtr] Задача #${taskId}: ${fromName} → ${targetName} | прошло ${daysPassed} дней ${daysInfo} | дата=${dateStr}`
  );

  if (debugComments) {
    const title =
      targetListId === LIST_GREEN_ID
        ? "зеленый список"
        : "желтый список";
    await addDebugComment(taskId, `Задача была перемещена успешно в ${title}!`);
  }

  db[String(taskId)] = {
    dateStr,
    targetListId,
    updatedAt: new Date().toISOString(),
  };
  await saveDb(db);

  return { ok: true, action: "moved" };
}

export async function runCenterExtr({ limit = 200, debugComments = false } = {}) {
  const dayMsRaw = Number(process.env.DAY_MS || 24 * 60 * 60 * 1000);
  const dayMs = Number.isFinite(dayMsRaw) && dayMsRaw > 0 ? dayMsRaw : 24 * 60 * 60 * 1000;
  const nowRaw =
    process.env.NOW_MS != null && String(process.env.NOW_MS).trim() !== ""
      ? Number(process.env.NOW_MS)
      : Date.now();
  const nowMs = Number.isFinite(nowRaw) ? nowRaw : Date.now();

  const notifyCooldownMsRaw = Number(process.env.NOTIFY_COOLDOWN_MS || 24 * 60 * 60 * 1000);
  const notifyCooldownMs = Number.isFinite(notifyCooldownMsRaw) && notifyCooldownMsRaw > 0 ? notifyCooldownMsRaw : 24 * 60 * 60 * 1000;

  const greenMaxDaysRaw = Number(process.env.THRESHOLD_GREEN_MAX || 20);
  const yellowMaxDaysRaw = Number(process.env.THRESHOLD_YELLOW_MAX || 30);
  const greenMaxDays = Number.isFinite(greenMaxDaysRaw) && greenMaxDaysRaw >= 0 ? greenMaxDaysRaw : 20;
  const yellowMaxDays = Number.isFinite(yellowMaxDaysRaw) && yellowMaxDaysRaw >= 0 ? yellowMaxDaysRaw : 30;

  const ctx = {
    nowMs,
    dayMs,
    debugComments,
    notifyCooldownMs,
    greenMaxDays,
    yellowMaxDays,
  };
  const db = await loadDb();

  let errors = 0;
  let fromRegister = 0;
  let fromDb = 0;
  let unchanged = 0;

  const res = await pyrusFetch(
    `/forms/${FORM_ID}/register`,
    { method: "GET" }
  );

  if (!res.ok) {
    const errText = await res.text();
    console.log(`[CenterExtr] Ошибка register: ${res.status} ${res.statusText}\n${errText}`);
    return { tasksTotal: 0, fromRegister: 0, fromDb: 0, errors: 1 };
  }

  const data = await res.json();
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];

  const sliced = tasks.slice(0, limit);
  const registerIds = new Set();
  
  if (sliced.length > 0) {
    console.log(`[CenterExtr] 📥 API: получено ${sliced.length} задач, обработка...`);
  }
  
  for (const task of sliced) {
    const taskId = task?.id;
    if (!taskId) continue;
    registerIds.add(taskId);
    fromRegister += 1;

    const fields = Array.isArray(task?.fields) ? task.fields : [];
    const dateStr = extractDateFromFields(fields);

    try {
      const r = await reconcileTaskLists(taskId, dateStr, db, ctx);
      if (!r.ok && r.action !== "no_date") {
        errors += 1;
      }
    } catch (e) {
      errors += 1;
      console.log(`[CenterExtr] ❌ Задача #${taskId}: ошибка обработки -`, e?.message || e);
    }
  }

  const trackedIds = Object.keys(db).filter((k) => /^\d+$/.test(k));
  
  if (trackedIds.length > 0) {
    console.log(`[CenterExtr] 💾 БД: проверка ${trackedIds.length} задач...`);
  }
  
  for (const key of trackedIds) {
    const taskId = Number(key);
    if (registerIds.has(taskId)) continue;
    fromDb += 1;

    try {
      const taskRes = await pyrusFetch(`/tasks/${taskId}`, { method: "GET" });
      if (!taskRes.ok) {
        const errText = await taskRes.text();
        console.log(`[CenterExtr] ❌ Задача #${taskId}: не удалось получить из Pyrus`);
        errors += 1;
        continue;
      }

      const full = await taskRes.json();
      const task = full?.task;

      // Проверяем, закрыта ли задача в Pyrus
      if (task?.is_closed) {
        await removeTaskFromAllLists(taskId).catch(() => {});
        delete db[key];
        await saveDb(db);
        console.log(`[CenterExtr] 🔒 Задача #${taskId}: закрыта в Pyrus, удалена из базы и со всех списков`);
        if (debugComments) {
          await addDebugComment(taskId, "Задача закрыта — удалена из базы и снята со всех списков.").catch(() => {});
        }
        continue;
      }

      const fields = task?.fields;
      const dateStr = extractDateFromFields(fields);

      const r = await reconcileTaskLists(taskId, dateStr, db, ctx);
      if (r.action === "unchanged") {
        unchanged += 1;
        console.log(`[CenterExtr] ✓ Задача #${taskId}: без изменений`);
      } else if (!r.ok && r.action !== "no_date") {
        errors += 1;
      }
    } catch (e) {
      errors += 1;
      console.log(`[CenterExtr] ❌ Задача #${taskId}: ошибка обработки -`, e?.message || e);
    }
  }

  const summary = {
    tasksTotal: tasks.length,
    fromRegister,
    fromDb,
    unchanged,
    errors,
  };

  let summaryMsg = `[CenterExtr] 📊 ${new Date().toISOString()} - `;
  if (fromRegister > 0) summaryMsg += `API: ${fromRegister} задач`;
  if (fromDb > 0) summaryMsg += `${fromRegister > 0 ? " | " : ""}БД: ${fromDb} задач`;
  if (unchanged > 0) summaryMsg += `${fromRegister > 0 || fromDb > 0 ? " | " : ""}без изменений: ${unchanged}`;
  if (errors > 0) summaryMsg += ` | ❌ ошибок: ${errors}`;
  if (fromRegister === 0 && fromDb === 0) summaryMsg += "нечего обрабатывать";

  console.log(summaryMsg);

  return summary;
}
