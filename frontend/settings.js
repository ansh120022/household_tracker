requireHousehold();

const tabs = document.querySelectorAll(".tabs button");
const panels = {
  consumables: document.querySelector("#consumables"),
  tasks: document.querySelector("#tasks"),
};

for (const tab of tabs) {
  tab.addEventListener("click", () => showTab(tab.dataset.tab));
}

function showTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", selected);
  }
  for (const [key, panel] of Object.entries(panels)) {
    panel.hidden = key !== name;
  }
}

const shareButton = document.querySelector("#share-link");
shareButton.addEventListener("click", () => shareInviteLink(shareButton));

document.querySelector("#logout").addEventListener("click", () => {
  if (!confirm("Log out? You'll need an invite link to come back.")) return;
  localStorage.removeItem(HOUSEHOLD_KEY);
  location.href = "welcome.html";
});

const library = document.querySelector("#library");
const sheet = document.querySelector("#sheet");
const form = sheet.querySelector("form");
const fields = form.elements;
const sheetTitle = document.querySelector("#sheet-title");
const deleteButton = document.querySelector("#delete");
let editingId = null;

let loadConsumablesVersion = 0;

async function loadConsumables() {
  const version = ++loadConsumablesVersion;
  const response = await api("/consumables");
  const consumables = await response.json();
  if (version !== loadConsumablesVersion) return;
  library.replaceChildren(...consumables.map(row));
}

function row(c) {
  const li = document.createElement("li");

  const text = document.createElement("div");
  const name = document.createElement("div");
  name.textContent = c.name;
  const period = document.createElement("div");
  period.className = "period";
  period.textContent = c.period ?? "One time";
  text.append(name, period);

  const status = document.createElement("span");
  status.className = "status";
  status.textContent = c.status;

  if (c.image_url) {
    const img = document.createElement("img");
    img.src = c.image_url;
    img.alt = "";
    img.className = "thumb";
    li.append(img);
  }
  li.append(text, status);
  li.addEventListener("click", () => openEdit(c));
  return li;
}

function openAdd() {
  editingId = null;
  sheetTitle.textContent = "New consumable";
  form.reset();
  fields.period.value = "monthly";
  deleteButton.hidden = true;
  sheet.returnValue = "";
  sheet.showModal();
}

function openEdit(c) {
  editingId = c.id;
  sheetTitle.textContent = "Edit consumable";
  fields.name.value = c.name;
  fields.period.value = c.period ?? "";
  fields.status.value = c.status;
  fields.image.value = "";
  deleteButton.hidden = false;
  sheet.returnValue = "";
  sheet.showModal();
}

document.querySelector("#add").addEventListener("click", () => {
  if (panels.tasks.hidden) {
    openAdd();
  } else {
    openTask();
  }
});

sheet.addEventListener("close", () => saveConsumable().catch(showRequestError));

async function saveConsumable() {
  let id = editingId;
  if (sheet.returnValue === "delete") {
    if (confirm(`Delete ${fields.name.value}? This can't be undone.`)) {
      await api(`/consumables/${id}`, { method: "DELETE" });
      await loadConsumables();
    }
    return;
  }
  if (sheet.returnValue !== "save") return;

  const body = JSON.stringify({
    name: fields.name.value,
    period: fields.period.value || null,
    status: fields.status.value,
  });
  const file = fields.image.files[0];
  const photo = file ? await shrink(file) : null;
  const response = await api(id ? `/consumables/${id}` : "/consumables", {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (photo) {
    id = (await response.json()).id;
    await api(`/consumables/${id}/image`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: photo,
    });
  }
  await loadConsumables();
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}

const taskLibrary = document.querySelector("#task-library");
const taskSheet = document.querySelector("#task-sheet");
const taskForm = taskSheet.querySelector("form");
const taskFields = taskForm.elements;
const deleteTaskButton = document.querySelector("#delete-task");
let editingTaskId = null;

let loadTasksVersion = 0;

async function loadTasks() {
  const version = ++loadTasksVersion;
  const response = await api("/tasks");
  const tasks = await response.json();
  if (version !== loadTasksVersion) return;
  taskLibrary.replaceChildren(...tasks.map(taskRow));
}

function taskRow(t) {
  const li = document.createElement("li");

  const text = document.createElement("div");
  const name = document.createElement("div");
  name.textContent = t.name;
  const period = document.createElement("div");
  period.className = "period";
  period.textContent = t.period;
  text.append(name, period);

  const difficulty = document.createElement("span");
  difficulty.className = "difficulty";
  difficulty.textContent = t.difficulty;

  li.append(text, difficulty);
  li.tabIndex = 0;
  li.setAttribute("role", "button");
  li.addEventListener("click", () => openTask(t));
  li.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openTask(t);
    }
  });
  return li;
}

function openTask(task = null) {
  editingTaskId = task?.id ?? null;
  taskForm.reset();
  deleteTaskButton.hidden = !task;
  document.querySelector("#task-sheet-title").textContent = task ? "Edit task" : "New task";
  if (task) {
    taskFields.name.value = task.name;
    taskFields.period.value = task.period;
    taskFields.difficulty.value = task.difficulty;
  }
  taskSheet.returnValue = "";
  taskSheet.showModal();
}

taskSheet.addEventListener("close", () => saveTask().catch(showRequestError));

async function saveTask() {
  const id = editingTaskId;
  if (id && taskSheet.returnValue === "delete") {
    await api(`/tasks/${id}`, { method: "DELETE" });
    await loadTasks();
    return;
  }
  if (taskSheet.returnValue !== "save") return;
  await api(id ? `/tasks/${id}` : "/tasks", {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: taskFields.name.value,
      period: taskFields.period.value,
      difficulty: taskFields.difficulty.value,
    }),
  });
  await loadTasks();
}

function refreshSettings() {
  Promise.all([loadConsumables(), loadTasks()]).catch(showRequestError);
}

refreshSettings();
watchHousehold(refreshSettings);
