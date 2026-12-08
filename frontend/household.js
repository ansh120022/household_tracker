const HOUSEHOLD_KEY = "household";

function householdCode() {
  return localStorage.getItem(HOUSEHOLD_KEY);
}

function requireHousehold() {
  if (!householdCode()) {
    location.href = "welcome.html";
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: {
      ...options.headers,
      "X-Household-Code": householdCode(),
    },
  });
  if (response.status === 401) location.href = "welcome.html";
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response;
}

function showRequestError() {
  document.querySelector("#request-error").textContent = "Couldn’t update the household. Try again.";
}

function inviteLink() {
  return `${location.origin}/welcome.html?code=${encodeURIComponent(householdCode())}`;
}

async function shareInviteLink(button) {
  const link = inviteLink();

  if (navigator.share) {
    try {
      await navigator.share({ text: "Join our household:", url: link });
    } catch {
      // Closing the share sheet without choosing an app also lands here.
    }
    return;
  }

  const label = button.textContent;
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(link);
    button.textContent = "Link copied ✓";
  } catch {
    button.textContent = "Couldn't copy";
  }
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 2000);
}

function watchHousehold(refresh) {
  const code = householdCode();
  if (!code) return;

  function connect() {
    const url = new URL("/changes", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => socket.send(code));
    socket.addEventListener("message", refresh);
    socket.addEventListener("close", ({ code: closeCode }) => {
      if (closeCode === 1008) {
        location.href = "welcome.html";
      } else {
        setTimeout(connect, 2000);
      }
    });
  }

  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  connect();
}
