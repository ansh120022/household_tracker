requireHousehold();

const tabs = document.querySelectorAll(".tabs button");
const panels = {
  "to-buy": document.querySelector("#to-buy"),
  "to-do": document.querySelector("#to-do"),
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
  addButton.hidden = name !== "to-buy";
}

const list = document.querySelector("#list");
let consumables = [];
let shoppingResponse = "";
let tasksResponse = "";

let loadShoppingListVersion = 0;

async function loadShoppingList() {
  const version = ++loadShoppingListVersion;
  const response = await api("/consumables");
  const data = await response.text();
  if (version !== loadShoppingListVersion) return;
  if (data === shoppingResponse) return;
  consumables = JSON.parse(data);
  shoppingResponse = data;
  const toBuy = consumables.filter((c) => c.needs_restock);
  list.replaceChildren(...toBuy.map(row));
  if (picker.open) renderPicker();
}

function row(c) {
  const li = document.createElement("li");

  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "buy-" + c.id;

  const label = document.createElement("label");
  label.htmlFor = box.id;
  label.textContent = c.name;

  li.append(box);
  if (c.image_url) {
    const img = document.createElement("img");
    img.src = c.image_url;
    img.alt = "";
    img.className = "thumb";
    li.append(img);
  }
  li.append(label);
  box.addEventListener("change", () => check(c.id, li));
  return li;
}

async function check(id, li) {
  await changeRow(li, () => api(`/consumables/${id}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "full" }),
  }), loadShoppingList);
}

const todo = document.querySelector("#todo");
const filters = document.querySelectorAll(".filters button");
let difficulty = "all";

for (const filter of filters) {
  filter.addEventListener("click", () => showDifficulty(filter.dataset.difficulty));
}

function showDifficulty(name) {
  difficulty = name;
  for (const filter of filters) {
    const selected = filter.dataset.difficulty === name;
    filter.classList.toggle("active", selected);
    filter.setAttribute("aria-pressed", selected);
  }
  renderTodo();
}

let tasks = [];

let loadTodoListVersion = 0;

async function loadTodoList() {
  const version = ++loadTodoListVersion;
  const response = await api("/tasks");
  const data = await response.text();
  if (version !== loadTodoListVersion) return;
  if (data === tasksResponse) return;
  tasks = JSON.parse(data);
  tasksResponse = data;
  renderTodo();
}

function renderTodo() {
  const due = tasks.filter(
    (t) => t.is_due && (difficulty === "all" || t.difficulty === difficulty)
  );
  todo.replaceChildren(...due.map(todoRow));
}

function todoRow(t) {
  const li = document.createElement("li");

  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "do-" + t.id;

  const label = document.createElement("label");
  label.htmlFor = box.id;
  label.textContent = t.name;

  li.append(box, label);
  box.addEventListener("change", () => done(t, li));
  return li;
}

async function done(t, li) {
  await changeRow(li, async () => {
    await api(`/tasks/${t.id}/done`, { method: "POST" });
    showUndo(t);
  }, loadTodoList);
}

async function changeRow(li, save, refresh) {
  const checkbox = li.querySelector("input");
  checkbox.disabled = true;
  try {
    await save();
    li.remove();
  } catch (error) {
    showRequestError(error);
    checkbox.checked = false;
    checkbox.disabled = false;
    return;
  }
  refresh().catch(showRequestError);
}

const toast = document.querySelector("#toast");
const toastText = document.querySelector("#toast-text");
const UNDO_MS = 3000;
let undoTimer = null;
let undoTask = null;

function showUndo(t) {
  undoTask = t;
  toastText.textContent = `${t.name} done`;
  toast.hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(hideUndo, UNDO_MS);
}

function hideUndo() {
  clearTimeout(undoTimer);
  toast.hidden = true;
}

document.querySelector("#undo").addEventListener("click", () => undo().catch(showRequestError));

async function undo() {
  const t = undoTask;
  hideUndo();
  await api(`/tasks/${t.id}/last_done`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ last_done: t.last_done }),
  });
  await loadTodoList();
}

const addButton = document.querySelector("#add");
const picker = document.querySelector("#picker");
const search = document.querySelector("#search");
const pickerList = document.querySelector("#picker-list");
const STATUS_ORDER = ["finished", "running low", "full"];

addButton.addEventListener("click", () => openPicker().catch(showRequestError));

async function openPicker() {
  await loadShoppingList();
  search.value = "";
  renderPicker();
  picker.showModal();
  search.focus();
}

document.querySelector("#picker-close").addEventListener("click", () => picker.close());
search.addEventListener("input", renderPicker);

function renderPicker() {
  const query = search.value.trim();
  const lower = query.toLowerCase();
  const matches = consumables
    .filter((c) => c.name.toLowerCase().includes(lower))
    .sort(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        a.name.localeCompare(b.name)
    );
  const rows = matches.map(pickerRow);
  const exists = consumables.some((c) => c.name.toLowerCase() === lower);
  if (query && !exists) {
    rows.push(newRow(query));
  }
  pickerList.replaceChildren(...rows);
}

function pickerRow(c) {
  const li = document.createElement("li");
  if (c.image_url) {
    const img = document.createElement("img");
    img.src = c.image_url;
    img.alt = "";
    img.className = "thumb";
    li.append(img);
  }

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = c.name;

  const tag = document.createElement("span");
  if (c.needs_restock) {
    li.classList.add("on-list");
    tag.className = "tag";
    tag.textContent = "on list";
  } else {
    tag.className = "plus";
    tag.textContent = "+";
    li.addEventListener("click", () => addToList(c.id).catch(showRequestError));
  }

  li.append(name, tag);
  return li;
}

function newRow(name) {
  const li = document.createElement("li");
  li.className = "new";
  li.textContent = `+ Add "${name}"`;
  li.addEventListener("click", () => createAndAdd(name).catch(showRequestError));
  return li;
}

async function addToList(id) {
  await api(`/consumables/${id}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "running low" }),
  });
  picker.close();
  await loadShoppingList();
}

async function createAndAdd(name) {
  await api("/consumables", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, status: "running low" }),
  });
  picker.close();
  await loadShoppingList();
}

function refreshLists() {
  Promise.all([loadShoppingList(), loadTodoList()]).catch(showRequestError);
}

refreshLists();
watchHousehold(refreshLists);
