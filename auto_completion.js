import { pyrusFetch } from "./pyrus.js";

const FORM_ID = 2415975;
const FILTER_FIELD_ID = 60;
const TABLE_KGT_ID = 52;
const TABLE_KGT_COL_ID = 53;
const TABLE_VMT_ID = 56;
const TABLE_VMT_COL_ID = 57;
const CHECKBOX_FIELD_ID = 60;

const CATALOG_KGT_ID = 291948;
const CATALOG_VMT_ID = 291949;

function extractFirstColumnNames(catalogJson) {
  const items = Array.isArray(catalogJson?.items) ? catalogJson.items : [];
  return items
    .map((it) => {
      const v = it?.values;
      if (!Array.isArray(v) || v.length < 1) return "";
      const first = v[0];
      return typeof first === "string" ? first.trim() : String(first ?? "").trim();
    })
    .filter(Boolean);
}

async function fetchCatalogFirstColumnNames(catalogId) {
  const res = await pyrusFetch(`/catalogs/${catalogId}`, { method: "GET" });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`catalog ${catalogId}: ${res.status} ${errText}`);
  }
  const data = await res.json();
  return extractFirstColumnNames(data);
}

function buildKgtTableField(names) {
  return {
    id: TABLE_KGT_ID,
    type: "table",
    name: "КГТ",
    tooltip: "",
    value: names.map((name, row_id) => ({
      row_id,
      cells: [
        {
          id: TABLE_KGT_COL_ID,
          type: "text",
          name: "Название",
          tooltip: "",
          parent_id: TABLE_KGT_ID,
          value: name,
        },
      ],
    })),
  };
}

function buildVmtTableField(names) {
  return {
    id: TABLE_VMT_ID,
    type: "table",
    name: "ВМТ",
    tooltip: "",
    value: names.map((name, row_id) => ({
      row_id,
      cells: [
        {
          id: TABLE_VMT_COL_ID,
          type: "text",
          name: "Название",
          tooltip: "",
          parent_id: TABLE_VMT_ID,
          value: name,
        },
      ],
    })),
  };
}

function buildCompletionFieldUpdates(kgtNames, vmtNames) {
  return [
    buildKgtTableField(kgtNames),
    buildVmtTableField(vmtNames),
    { id: CHECKBOX_FIELD_ID, value: "checked" },
  ];
}

export async function runAutoCompletion({ limit = 200 } = {}) {
  let kgtNames;
  let vmtNames;
  try {
    [kgtNames, vmtNames] = await Promise.all([
      fetchCatalogFirstColumnNames(CATALOG_KGT_ID),
      fetchCatalogFirstColumnNames(CATALOG_VMT_ID),
    ]);
  } catch (e) {
    console.log(`[auto_completion] Ошибка загрузки каталогов: ${e?.message || e}`);
    return { tasksTotal: 0, processed: 0, updated: 0, errors: 1 };
  }

  if (kgtNames.length === 0 || vmtNames.length === 0) {
    console.log(
      `[auto_completion] Пустые строки каталога: КГТ=${kgtNames.length}, ВМТ=${vmtNames.length}`
    );
    return { tasksTotal: 0, processed: 0, updated: 0, errors: 1 };
  }

  const res = await pyrusFetch(`/forms/${FORM_ID}/register?fld${FILTER_FIELD_ID}=unchecked`, {
    method: "GET",
  });

  if (!res.ok) {
    const errText = await res.text();
    console.log(`[auto_completion] Ошибка register: ${res.status} ${res.statusText}\n${errText}`);
    return { tasksTotal: 0, processed: 0, updated: 0, errors: 1 };
  }

  const data = await res.json();
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
  const sliced = tasks.slice(0, limit);

  if (sliced.length > 0) {
    console.log(`[auto_completion] 📥 задач с fld${FILTER_FIELD_ID}=unchecked: ${sliced.length}`);
  }

  let updated = 0;
  let errors = 0;

  const field_updates = buildCompletionFieldUpdates(kgtNames, vmtNames);

  for (const task of sliced) {
    const taskId = task?.id;
    if (!taskId) continue;

    const upd = await pyrusFetch(`/tasks/${taskId}/comments`, {
      method: "POST",
      body: JSON.stringify({
        skip_notification: true,
        field_updates,
      }),
    });

    if (!upd.ok) {
      errors += 1;
      console.log(`[auto_completion] Задача #${taskId} — ошибка:\n${await upd.text()}`);
      continue;
    }

    updated += 1;
    console.log(`[auto_completion] Задача #${taskId} — таблицы и галочка записаны`);
  }

  return {
    tasksTotal: tasks.length,
    processed: sliced.length,
    updated,
    errors,
  };
}
