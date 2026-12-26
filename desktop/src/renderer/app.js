const api = window.ownerAgent;
const $ = (id) => document.getElementById(id);

const STATE_LABELS = {
  online: "在线",
  busy: "忙碌",
  away: "离开",
  invisible: "隐身",
  offline: "离线",
};
const PRESETS = ["Coding", "Writing", "Editing", "Musicing", "Chatting", "Browsing", "Watching", "Gaming", "Resting"];

const els = {
  connDot: $("conn-dot"),
  statusDot: $("status-dot"),
  statusText: $("status-text"),
  modeBadge: $("mode-badge"),
  stateSelect: $("state-select"),
  activityInput: $("activity-input"),
  presets: $("activity-presets"),
  serverUrl: $("server-url"),
  tokenInput: $("token-input"),
  autoStart: $("auto-start"),
  autoStartNote: $("auto-start-note"),
  showWindowTitle: $("show-window-title"),
  idleMinutes: $("idle-minutes"),
  statusHint: $("status-hint"),
  takeControl: $("take-control"),
  settingsResult: $("settings-result"),
  toast: $("toast"),
};

let toastTimer = null;

function cleanError(error) {
  const raw = error && error.message ? String(error.message) : String(error ?? "未知错误");
  return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "");
}

function toast(message, isError) {
  els.toast.textContent = message;
  els.toast.classList.toggle("error", !!isError);
  els.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function setDot(element, kind) {
  element.className = `dot${kind ? ` ${kind}` : ""}`;
}

function statusLabel(status) {
  if (!status) return "未连接";
  if (!status.online) return "离线";
  const state = STATE_LABELS[status.state] || status.state;
  return status.activity ? `${state} · ${status.activity}` : state;
}

function statusDotKind(status) {
  if (!status || !status.online) return "";
  if (status.state === "busy") return "warn";
  if (status.state === "away") return "";
  if (status.state === "invisible") return "";
  return "ok";
}

function renderState(next) {
  if (next.connection === "ok") {
    setDot(els.connDot, next.idlePaused ? "warn" : "ok");
    els.statusText.textContent = next.idlePaused ? "空闲中 · 已暂停心跳" : statusLabel(next.status);
  } else if (next.connection === "unconfigured") {
    setDot(els.connDot, "warn");
    els.statusText.textContent = "未配置设备令牌";
  } else if (next.connection === "superseded") {
    setDot(els.connDot, "error");
    els.statusText.textContent = next.error || "已被另一台设备接管";
  } else {
    setDot(els.connDot, "error");
    els.statusText.textContent = next.error || "连接失败";
  }
  setDot(els.statusDot, statusDotKind(next.status));
  els.statusHint.textContent = `桌面助手会根据前台应用自动推断你在做什么；自动模式下空闲 ${next.idleMinutes} 分钟未操作即停止心跳，网站判定离线。`;

  els.modeBadge.textContent = next.manual ? "手动" : "自动识别";

  if (document.activeElement !== els.stateSelect) {
    els.stateSelect.value = next.manualState;
  }
  if (document.activeElement !== els.activityInput) {
    els.activityInput.value = next.manual ? next.manualActivity : (next.status && next.status.activity) || "";
  }
  if (document.activeElement !== els.serverUrl) {
    els.serverUrl.value = next.serverUrl;
  }
  if (document.activeElement !== els.idleMinutes) {
    els.idleMinutes.value = next.idleMinutes;
  }
  els.autoStart.checked = !!next.autoStart;
  els.showWindowTitle.checked = next.showWindowTitle !== false;
  els.autoStartNote.hidden = !!next.packaged;
}

function buildControls() {
  for (const [value, label] of Object.entries(STATE_LABELS)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    els.stateSelect.appendChild(option);
  }
  for (const preset of PRESETS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = preset;
    button.addEventListener("click", () => {
      // 可多选：再次点击移除，多项用 " + " 连接
      const parts = els.activityInput.value
        .split(" + ")
        .map((part) => part.trim())
        .filter(Boolean);
      const index = parts.indexOf(preset);
      if (index >= 0) parts.splice(index, 1);
      else parts.push(preset);
      els.activityInput.value = parts.join(" + ");
      els.activityInput.focus();
    });
    els.presets.appendChild(button);
  }
}

function showTab(tab) {
  if (!["status", "settings"].includes(tab)) return;
  for (const button of document.querySelectorAll(".tab")) {
    button.classList.toggle("active", button.dataset.tab === tab);
  }
  for (const name of ["status", "settings"]) {
    $(`tab-${name}`).hidden = name !== tab;
  }
}

async function saveStatus(manual) {
  const saveButton = $("save-status");
  const autoButton = $("use-auto");
  saveButton.disabled = true;
  autoButton.disabled = true;
  try {
    const next = await api.setStatus({
      state: els.stateSelect.value,
      activity: els.activityInput.value.trim(),
      manual,
    });
    renderState(next);
    toast(manual ? "已切换为手动状态" : "已恢复自动识别");
  } catch (error) {
    toast(cleanError(error), true);
  } finally {
    saveButton.disabled = false;
    autoButton.disabled = false;
  }
}

async function saveSettings() {
  const button = $("save-settings");
  button.disabled = true;
  els.settingsResult.textContent = "保存中…";
  try {
    const token = els.tokenInput.value.trim();
    const next = await api.saveSettings({
      serverUrl: els.serverUrl.value.trim(),
      token: token || undefined,
      autoStart: els.autoStart.checked,
      showWindowTitle: els.showWindowTitle.checked,
      idleMinutes: Number(els.idleMinutes.value),
    });
    els.tokenInput.value = "";
    renderState(next);
    els.settingsResult.textContent = "设置已保存";
    toast("设置已保存");
  } catch (error) {
    els.settingsResult.textContent = cleanError(error);
    toast(cleanError(error), true);
  } finally {
    button.disabled = false;
  }
}

async function takeControl() {
  els.takeControl.disabled = true;
  try {
    const next = await api.takeControl();
    renderState(next);
    toast("已接管上报");
  } catch (error) {
    toast(cleanError(error), true);
  } finally {
    els.takeControl.disabled = false;
  }
}

async function testConnection() {
  const button = $("test-connection");
  button.disabled = true;
  els.settingsResult.textContent = "正在测试…";
  try {
    const result = await api.testConnection();
    els.settingsResult.textContent = result.ok ? "连接成功" : `连接失败：${result.error}`;
    toast(result.ok ? "连接成功" : "连接失败", !result.ok);
  } catch (error) {
    els.settingsResult.textContent = cleanError(error);
    toast(cleanError(error), true);
  } finally {
    button.disabled = false;
  }
}

function bindEvents() {
  for (const button of document.querySelectorAll(".tab")) {
    button.addEventListener("click", () => showTab(button.dataset.tab));
  }
  $("hide-btn").addEventListener("click", () => void api.hide());
  $("save-status").addEventListener("click", () => void saveStatus(true));
  $("use-auto").addEventListener("click", () => void saveStatus(false));
  els.takeControl.addEventListener("click", () => void takeControl());
  $("save-settings").addEventListener("click", () => void saveSettings());
  $("test-connection").addEventListener("click", () => void testConnection());
  $("quit-app").addEventListener("click", () => {
    if (window.confirm("退出后网站会显示站主离线，确定退出？")) void api.quit();
  });
  els.activityInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") void saveStatus(true);
  });
  els.serverUrl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") void saveSettings();
  });
}

async function init() {
  if (!api) {
    els.statusText.textContent = "预加载脚本加载失败";
    setDot(els.connDot, "error");
    return;
  }
  buildControls();
  bindEvents();
  api.onUpdate(renderState);
  api.onNavigate(showTab);
  try {
    renderState(await api.getState());
  } catch (error) {
    toast(cleanError(error), true);
  }
  showTab("status");
}

void init();
