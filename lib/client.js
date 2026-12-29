window.__ModuleLoader__.load({ id: "@shuxidemosheng/dsh-todolist", factory: (require) => { var module = { exports: {} }; var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.tsx
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var import_react = require("react");
var import_client = require("react-dom/client");

// src/markdown.ts
function countTodos(items) {
  const counts = { total: items.length, completed: 0, inProgress: 0, pending: 0 };
  for (const item of items) {
    if (item.status === "completed") counts.completed++;
    else if (item.status === "in_progress") counts.inProgress++;
    else counts.pending++;
  }
  return counts;
}
function formatTodoChecklist(items) {
  if (items.length === 0) return null;
  const counts = countTodos(items);
  const summary = counts.inProgress > 0 ? `${counts.completed}/${counts.total} \u5DF2\u5B8C\u6210 \xB7 ${counts.inProgress} \u8FDB\u884C\u4E2D` : `${counts.completed}/${counts.total} \u5DF2\u5B8C\u6210`;
  const lines = items.map((item) => {
    const box = item.status === "completed" ? "x" : " ";
    const text = item.content.replace(/\s+/g, " ").trim();
    const priority = item.priority ? ` [${item.priority}]` : "";
    const active = item.status === "in_progress" ? "\uFF08\u8FDB\u884C\u4E2D\uFF09" : "";
    return `- [${box}] ${text}${priority}${active}`;
  });
  return [`## \u4EFB\u52A1\u6E05\u5355\uFF08${summary}\uFF09`, "", ...lines].join("\n");
}

// src/client.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var BRIDGE_ID = "todo-plus-bridge";
var HEADER_ACTION_ID = "todo-plus-header-action";
var ANCHOR_ID = "dsh-todo-plus-anchor";
var subagents = [];
var activeSessionId;
var sessionsService = null;
function deriveSubagents(snapshot, sessionId) {
  if (!snapshot || sessionId === void 0) return [];
  const values = snapshot?.projectionsBySession?.[String(sessionId)]?.values;
  const rawCatalog = values?.subagentCatalog;
  const catalog = Array.isArray(rawCatalog) ? rawCatalog : [];
  const now = Date.now();
  const byId = /* @__PURE__ */ new Map();
  for (const entry of catalog) {
    const rawId = entry?.id;
    if (rawId === void 0 || rawId === null || rawId === "") continue;
    const id = String(rawId);
    const child = snapshot?.projectionsBySession?.[id]?.values;
    const timing = child?.subagentTiming;
    const active = timing?.active;
    const running = active !== void 0 && active !== null && typeof active.since === "number";
    const settled = typeof timing?.settledMs === "number" ? timing.settledMs : 0;
    const durationMs = running ? settled + Math.max(0, now - Number(active.since)) : settled;
    const label = typeof child?.title === "string" && child.title !== "" ? child.title : typeof entry?.label === "string" && entry.label !== "" ? entry.label : id;
    byId.set(id, { id, label, running, durationMs, mode: String(entry?.mode ?? "unknown") });
  }
  return [...byId.values()];
}
function setSubagents(next) {
  const changed = next.length !== subagents.length || next.some((s, i) => {
    const p = subagents[i];
    return p === void 0 || s.id !== p.id || s.label !== p.label || s.running !== p.running || s.durationMs !== p.durationMs || s.mode !== p.mode;
  });
  if (!changed) return;
  subagents = next;
  emit();
}
function refreshSubagents() {
  if (sessionsService === null) return;
  try {
    setSubagents(deriveSubagents(sessionsService.list.getSnapshot(), activeSessionId));
  } catch {
  }
}
function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1e3));
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return hours === 0 ? `${days}\u5929` : `${days}\u5929${hours}\u5C0F\u65F6`;
  if (totalHours > 0) return `${totalHours}\u5C0F\u65F6${String(minutes).padStart(2, "0")}\u5206${String(seconds).padStart(2, "0")}\u79D2`;
  if (totalMinutes > 0) return `${totalMinutes}\u5206${String(seconds).padStart(2, "0")}\u79D2`;
  return `${seconds}\u79D2`;
}
var todos = [];
var panelOpen = false;
var collapsed = false;
var conversationActive = false;
var listStale = false;
var currentAction = "";
var subagentsExpanded = false;
var POS_STORAGE_KEY = "dsh-todo-plus.panelPos";
var PANEL_WIDTH_COLLAPSED = 240;
var PANEL_WIDTH_EXPANDED = 380;
var panelPos = loadPanelPos();
var listeners = /* @__PURE__ */ new Set();
function loadPanelPos() {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.x === "number" && typeof p?.y === "number") return { x: p.x, y: p.y };
  } catch {
  }
  return null;
}
function savePanelPos() {
  try {
    if (panelPos) localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(panelPos));
    else localStorage.removeItem(POS_STORAGE_KEY);
  } catch {
  }
}
function clampPos(x, y, width) {
  const maxX = Math.max(8, window.innerWidth - width - 8);
  const maxY = Math.max(8, window.innerHeight - 60);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}
function setPanelPos(pos, persist = false) {
  const changed = pos === null !== (panelPos === null) || pos !== null && panelPos !== null && (pos.x !== panelPos.x || pos.y !== panelPos.y);
  panelPos = pos;
  if (persist) savePanelPos();
  if (changed) emit();
}
function emit() {
  for (const listener of listeners) listener();
}
function setCurrentAction(action) {
  if (currentAction === action) return;
  currentAction = action;
  emit();
}
function setTodos(next, opts) {
  const value = next ?? [];
  if (next === null && (opts?.prev?.length ?? 0) > 0 && todos.length > 0) {
    if (!listStale) {
      listStale = true;
      emit();
    }
    return;
  }
  const changed = value.length !== todos.length || value.some((t, i) => t !== todos[i]);
  if (!changed && !listStale) return;
  todos = value;
  listStale = false;
  if (value.length > 0 && (opts?.autoOpen ?? true)) panelOpen = true;
  emit();
}
function resetSessionScope() {
  listStale = false;
  const hadTodos = todos.length > 0;
  if (hadTodos) todos = [];
  const hadSubagents = subagents.length > 0 || subagentsExpanded;
  activeSessionId = void 0;
  if (subagents.length > 0) subagents = [];
  subagentsExpanded = false;
  if (hadTodos || hadSubagents) emit();
}
function setPanelOpen(open) {
  if (panelOpen === open) return;
  panelOpen = open;
  emit();
}
function setCollapsed(next) {
  if (collapsed === next) return;
  collapsed = next;
  emit();
}
function setSubagentsExpanded(next) {
  if (subagentsExpanded === next) return;
  subagentsExpanded = next;
  emit();
}
var subscribe = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function dotColor(status) {
  if (status === "completed") return "#3fb950";
  if (status === "in_progress") return "#58a6ff";
  return "#8b949e";
}
function capsuleSummary(items) {
  const current = items.find((t) => t.status === "in_progress");
  if (current !== void 0) return { icon: "\u2192", text: current.content, color: "#58a6ff" };
  let lastDone;
  for (const t of items) if (t.status === "completed") lastDone = t;
  if (lastDone !== void 0) return { icon: "\u2713", text: lastDone.content, color: "#3fb950" };
  if (items.length > 0) {
    const done = items.filter((t) => t.status === "completed").length;
    return { icon: "\u2630", text: `\u5F85\u529E ${done}/${items.length}` };
  }
  return null;
}
var smallButtonStyle = {
  fontSize: 11,
  padding: "2px 8px",
  borderRadius: "var(--dsw-radius-sm, 8px)",
  border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
  opacity: 0.8
};
var COPY_FEEDBACK_MS = 1800;
async function copyTextToClipboard(text) {
  try {
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : void 0;
    if (clipboard !== void 0 && typeof clipboard.writeText === "function") {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
  }
  try {
    if (typeof document === "undefined") return false;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.setAttribute("aria-hidden", "true");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    const active = document.activeElement;
    document.body.appendChild(textarea);
    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      return typeof document.execCommand === "function" && document.execCommand("copy");
    } finally {
      textarea.remove();
      if (active !== null) {
        try {
          active.focus();
        } catch {
        }
      }
    }
  } catch {
    return false;
  }
}
var HYDRATION_WINDOW_MS = 2e3;
function deriveCurrentAction(s) {
  const nodes = s?.legacy?.nodes ?? s?.nodes;
  if (!nodes) return "";
  const vals = Object.values(nodes);
  const done = /* @__PURE__ */ new Set();
  let pending = null;
  for (let i = vals.length - 1; i >= 0 && i >= vals.length - 80; i--) {
    const n = vals[i];
    if (n?.kind === "tool-result" && n.callId !== void 0) {
      done.add(String(n.callId));
      if (pending) break;
    } else if (n?.kind === "assistant" && Array.isArray(n?.blocks)) {
      for (let j = n.blocks.length - 1; j >= 0; j--) {
        const b = n.blocks[j];
        const call = b?.call ?? (b?.callId ? b : null);
        if (call?.name && call.callId !== void 0) {
          if (!done.has(String(call.callId))) {
            pending = call;
            break;
          }
        }
      }
      if (pending) break;
    }
  }
  if (!pending?.name) return "";
  const name = String(pending.name);
  let detail = "";
  try {
    const a = JSON.parse(pending.argsRaw ?? "{}");
    detail = String(a.description ?? a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.query ?? "").replace(/\s+/g, " ").slice(0, 44);
  } catch {
  }
  return detail ? `${name} \xB7 ${detail}` : name;
}
function TodoBridge(props) {
  const value = props.useProjection?.("todos") ?? null;
  const boundaryAt = (0, import_react.useRef)(0);
  const prevValue = (0, import_react.useRef)(null);
  const running = props.useSession?.((s) => !!s?.running);
  const chatAction = props.useChat?.((s) => deriveCurrentAction(s)) ?? "";
  (0, import_react.useEffect)(() => {
    boundaryAt.current = performance.now();
    resetSessionScope();
    activeSessionId = props.sessionId;
    refreshSubagents();
    if (props.sessionId !== void 0 && sessionsService !== null) {
      try {
        sessionsService.refreshProjections(props.sessionId).catch(() => {
        });
      } catch {
      }
    }
  }, [props.sessionId]);
  (0, import_react.useEffect)(() => {
    conversationActive = true;
    emit();
    return () => {
      conversationActive = false;
      emit();
    };
  }, []);
  (0, import_react.useEffect)(() => {
    const live = performance.now() - boundaryAt.current > HYDRATION_WINDOW_MS;
    setTodos(value, { autoOpen: live, prev: prevValue.current });
    prevValue.current = value;
  }, [value]);
  (0, import_react.useEffect)(() => {
    setCurrentAction(chatAction || (running ? "\u6267\u884C\u4E2D\u2026" : ""));
  }, [chatAction, running]);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { id: ANCHOR_ID, "aria-hidden": true, style: { position: "absolute", width: 0, height: 0 } });
}
function TodoHeaderAction(_props) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "button",
    {
      type: "button",
      title: "\u4EFB\u52A1\u6E05\u5355",
      "aria-label": "\u4EFB\u52A1\u6E05\u5355",
      onClick: () => setPanelOpen(!panelOpen),
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: 12,
        padding: "3px 9px",
        borderRadius: "var(--dsw-radius-sm, 8px)",
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
        background: "transparent",
        color: "inherit",
        cursor: "pointer",
        opacity: 0.85
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, children: "\u2630" }),
        "\u4EFB\u52A1\u6E05\u5355"
      ]
    }
  );
}
function TodoCard(props) {
  const items = (0, import_react.useSyncExternalStore)(subscribe, () => todos, () => todos);
  const collapsedNow = (0, import_react.useSyncExternalStore)(subscribe, () => collapsed, () => collapsed);
  const stale = (0, import_react.useSyncExternalStore)(subscribe, () => listStale, () => listStale);
  const action = (0, import_react.useSyncExternalStore)(subscribe, () => currentAction, () => currentAction);
  const subs = (0, import_react.useSyncExternalStore)(subscribe, () => subagents, () => subagents);
  const subagentsExpandedNow = (0, import_react.useSyncExternalStore)(subscribe, () => subagentsExpanded, () => subagentsExpanded);
  const completed = items.filter((t) => t.status === "completed").length;
  const inProgress = items.filter((t) => t.status === "in_progress").length;
  const [copyState, setCopyState] = (0, import_react.useState)("idle");
  const copyTimer = (0, import_react.useRef)(null);
  const copyAlive = (0, import_react.useRef)(true);
  (0, import_react.useEffect)(() => {
    copyAlive.current = true;
    return () => {
      copyAlive.current = false;
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current);
        copyTimer.current = null;
      }
    };
  }, []);
  const flashCopyState = (next) => {
    if (!copyAlive.current) return;
    setCopyState(next);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => {
      copyTimer.current = null;
      if (copyAlive.current) setCopyState("idle");
    }, COPY_FEEDBACK_MS);
  };
  const onCopyClick = () => {
    const markdown = formatTodoChecklist(items);
    if (markdown === null) {
      flashCopyState("empty");
      return;
    }
    void copyTextToClipboard(markdown).then(
      (ok) => flashCopyState(ok ? "copied" : "failed"),
      () => flashCopyState("failed")
    );
  };
  const copyLabel = copyState === "copied" ? "\u5DF2\u590D\u5236 \u2713" : copyState === "failed" ? "\u590D\u5236\u5931\u8D25" : copyState === "empty" ? "\u6E05\u5355\u4E3A\u7A7A" : "\u590D\u5236\u6E05\u5355";
  const copyTitle = copyState === "copied" ? "\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F" : copyState === "failed" ? "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u6E05\u5355\u6587\u672C\u590D\u5236" : copyState === "empty" ? "\u6E05\u5355\u4E3A\u7A7A\uFF0C\u6682\u65E0\u53EF\u590D\u5236\u5185\u5BB9" : "\u590D\u5236\u5F53\u524D\u6E05\u5355\u4E3A Markdown";
  const widthNow = collapsedNow ? PANEL_WIDTH_COLLAPSED : PANEL_WIDTH_EXPANDED;
  const dragRef = (0, import_react.useRef)(null);
  const onHeaderPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: props.panelPos.x, origY: props.panelPos.y };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
    }
  };
  const onHeaderPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    setPanelPos(clampPos(d.origX + e.clientX - d.startX, d.origY + e.clientY - d.startY, widthNow));
  };
  const onHeaderPointerUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    savePanelPos();
  };
  const onHeaderDoubleClick = (e) => {
    if (e.target.closest("button")) return;
    setPanelPos(null, true);
  };
  const actionLine = action ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 11, opacity: 0.6, minHeight: 16 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, children: "\u2699" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: action })
  ] }) : null;
  const runningSubs = subs.filter((s) => s.running).length;
  const subagentLine = subs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { marginTop: actionLine ? 6 : 0, fontSize: 11 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
      "button",
      {
        type: "button",
        onClick: () => setSubagentsExpanded(!subagentsExpandedNow),
        title: "\u5C55\u5F00/\u6536\u8D77\u5B50\u4EE3\u7406\u72B6\u6001",
        "aria-label": "\u5C55\u5F00\u6216\u6536\u8D77\u5B50\u4EE3\u7406\u72B6\u6001",
        style: {
          display: "flex",
          alignItems: "center",
          gap: 6,
          width: "100%",
          padding: 0,
          background: "transparent",
          border: "none",
          color: "inherit",
          fontSize: 11,
          cursor: "pointer",
          opacity: 0.7,
          textAlign: "left"
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, children: subagentsExpandedNow ? "\u25BE" : "\u25B8" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "\u5B50\u4EE3\u7406" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { opacity: 0.85 }, children: runningSubs > 0 ? `${runningSubs} \u8FD0\u884C\u4E2D` : `${subs.length} \u4E2A` })
        ]
      }
    ),
    subagentsExpandedNow && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { display: "grid", gap: 4, marginTop: 5, paddingLeft: 4 }, children: subs.map((s) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, title: `${s.mode} \xB7 ${s.id}`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, style: {
        flex: "none",
        width: 6,
        height: 6,
        borderRadius: "50%",
        background: s.running ? "#58a6ff" : "#8b949e",
        boxShadow: s.running ? "0 0 0 2px rgba(88,166,255,0.2)" : "none"
      } }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: {
        minWidth: 0,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        flex: 1
      }, children: s.label }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { flex: "none", opacity: 0.55, fontVariantNumeric: "tabular-nums" }, children: s.running ? formatDuration(s.durationMs) : s.mode })
    ] }, s.id)) })
  ] }) : null;
  const header = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      onPointerDown: onHeaderPointerDown,
      onPointerMove: onHeaderPointerMove,
      onPointerUp: onHeaderPointerUp,
      onPointerCancel: onHeaderPointerUp,
      onDoubleClick: onHeaderDoubleClick,
      title: "\u62D6\u52A8\u79FB\u52A8\u9762\u677F\uFF1B\u53CC\u51FB\u590D\u4F4D\u5230\u9ED8\u8BA4\u4F4D\u7F6E",
      style: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
        rowGap: 6,
        fontSize: 12,
        fontWeight: 600,
        opacity: 0.85,
        marginBottom: collapsedNow ? 0 : 10,
        cursor: "grab",
        touchAction: "none",
        userSelect: "none"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "\u4EFB\u52A1\u6E05\u5355" }),
        stale && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { title: "\u65B0\u4E00\u8F6E\u5F00\u59CB\uFF0C\u7B49\u5F85\u6A21\u578B\u66F4\u65B0\u6E05\u5355", style: {
          fontWeight: 400,
          fontSize: 10,
          padding: "1px 6px",
          borderRadius: 999,
          border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
          opacity: 0.7
        }, children: "\u4E0A\u4E00\u8F6E" }),
        !collapsedNow && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { fontWeight: 400, opacity: 0.7 }, children: [
          completed,
          "/",
          items.length,
          inProgress > 0 ? ` \xB7 ${inProgress} \u8FDB\u884C\u4E2D` : ""
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { flex: 1 } }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 6, marginLeft: "auto" }, children: [
          !collapsedNow && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              onClick: onCopyClick,
              title: copyTitle,
              "aria-live": "polite",
              style: {
                ...smallButtonStyle,
                color: copyState === "copied" ? "#3fb950" : copyState === "failed" ? "#f85149" : "inherit"
              },
              children: copyLabel
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setCollapsed(!collapsedNow), title: collapsedNow ? "\u5C55\u5F00\u72B6\u6001" : "\u6536\u8D77\u4E3A\u80F6\u56CA", style: smallButtonStyle, children: collapsedNow ? "\u5C55\u5F00\u72B6\u6001" : "\u6536\u8D77\u4E3A\u80F6\u56CA" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setPanelOpen(false), title: "\u5173\u95ED", "aria-label": "\u5173\u95ED\u4EFB\u52A1\u6E05\u5355\u9762\u677F", style: smallButtonStyle, children: "\u2715" })
        ] })
      ]
    }
  );
  if (items.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { padding: "10px 14px 12px" }, children: [
      header,
      actionLine,
      subagentLine,
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: 12, opacity: 0.6, marginTop: actionLine || subagentLine ? 6 : 0 }, children: "\u6682\u65E0\u4EFB\u52A1\u3002\u6A21\u578B\u8C03\u7528 todo_write_plus \u540E\uFF0C\u6E05\u5355\u4F1A\u5B9E\u65F6\u51FA\u73B0\u5728\u8FD9\u91CC\u3002" })
    ] });
  }
  if (collapsedNow) {
    const summary = capsuleSummary(items);
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { padding: "8px 10px" }, children: [
      header,
      actionLine,
      subagentLine,
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          onClick: () => setCollapsed(false),
          title: "\u5C55\u5F00\u72B6\u6001",
          "aria-label": "\u5C55\u5F00\u72B6\u6001",
          style: {
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            maxWidth: "100%",
            fontSize: 12,
            padding: "5px 12px",
            borderRadius: 999,
            border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
            background: "transparent",
            color: "inherit",
            cursor: "pointer",
            opacity: stale ? 0.6 : void 0
          },
          children: summary === null ? "\u4EFB\u52A1\u6E05\u5355" : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, style: { flex: "none", color: summary.color ?? "inherit", opacity: summary.color === void 0 ? 0.75 : 1 }, children: summary.icon }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: summary.text })
          ] })
        }
      )
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { padding: "10px 14px 14px", fontFamily: "inherit" }, children: [
    header,
    actionLine,
    subagentLine,
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { style: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8, opacity: stale ? 0.6 : void 0 }, children: items.map((todo, index) => (
      // key 带序号：模型有时会提交两条文字完全相同的待办（服务端会加后缀去重，
      // 但历史日志里可能已有重复内容），只按 content 做 key 会让 React 合并/漏渲染条目。
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 13, lineHeight: 1.5 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": true, style: {
          flex: "none",
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: dotColor(todo.status),
          marginTop: 5,
          boxShadow: todo.status === "in_progress" ? "0 0 0 3px rgba(88,166,255,0.2)" : "none"
        } }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: {
          textDecoration: todo.status === "completed" ? "line-through" : "none",
          opacity: todo.status === "completed" ? 0.55 : todo.status === "pending" ? 0.75 : 1,
          wordBreak: "break-word"
        }, children: [
          todo.content,
          todo.priority ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: {
            marginLeft: 6,
            fontSize: 11,
            padding: "1px 5px",
            borderRadius: 4,
            border: "1px solid currentColor",
            opacity: 0.65,
            verticalAlign: "1px"
          }, children: todo.priority }) : null,
          todo.status === "in_progress" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { marginLeft: 6, fontSize: 11, opacity: 0.6, fontStyle: "italic" }, children: "\u8FDB\u884C\u4E2D" }) : null
        ] })
      ] }, `${index}:${todo.content}`)
    )) })
  ] });
}
function anchorRightEdge() {
  let el = document.getElementById(ANCHOR_ID);
  while (el && el !== document.body) {
    const rect = el.getBoundingClientRect();
    if (rect.width >= 500) return rect.right;
    el = el.parentElement;
  }
  return NaN;
}
function TodoOverlay() {
  const open = (0, import_react.useSyncExternalStore)(subscribe, () => panelOpen, () => panelOpen);
  const active = (0, import_react.useSyncExternalStore)(subscribe, () => conversationActive, () => conversationActive);
  const collapsedNow = (0, import_react.useSyncExternalStore)(subscribe, () => collapsed, () => collapsed);
  const posNow = (0, import_react.useSyncExternalStore)(subscribe, () => panelPos, () => panelPos);
  const [, resizeTick] = (0, import_react.useState)(0);
  (0, import_react.useEffect)(() => {
    const onResize = () => resizeTick((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  if (!open || !active) return null;
  const width = collapsedNow ? PANEL_WIDTH_COLLAPSED : PANEL_WIDTH_EXPANDED;
  const freePos = posNow ? clampPos(posNow.x, posNow.y, width) : null;
  const anchorRight = freePos ? NaN : anchorRightEdge();
  const anchored = !freePos && Number.isFinite(anchorRight);
  const anchoredLeft = anchored ? Math.max(12, Math.min(anchorRight - width, window.innerWidth - width - 12)) : NaN;
  const defaultTop = 100;
  const effPos = freePos ? { x: freePos.x, y: freePos.y } : anchored ? { x: anchoredLeft, y: defaultTop } : { x: window.innerWidth - width - 20, y: defaultTop };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: {
    position: "absolute",
    top: effPos.y,
    width,
    left: effPos.x,
    maxHeight: "calc(100vh - 180px)",
    overflowY: "auto",
    // 浮层材质复刻 dsh 原生菜单（实测其悬浮面板配方）：
    // 半透明表面 + blur(40px) 毛玻璃；描边不是 border，而是 boxShadow 里的
    // 0.5px 发丝环（暗色主题为白 16%）+ 两层 4%~5% 超柔投影；圆角取
    // --dsw-radius-lg(16px)。全部走宿主 token，亮暗主题自动跟随。
    background: "var(--dsw-menu-surface-fill, rgba(67, 69, 74, 0.45))",
    backdropFilter: "blur(40px) saturate(1.5)",
    WebkitBackdropFilter: "blur(40px) saturate(1.5)",
    boxShadow: "0 0 0 0.5px var(--dsw-alias-border-l3, rgba(255,255,255,0.16)), 0 3px 8px rgba(0,0,0,0.04), 0 0 20px rgba(0,0,0,0.05)",
    borderRadius: "var(--dsw-radius-lg, 16px)",
    color: "var(--dsw-alias-label-primary, #e6e6e6)",
    pointerEvents: "auto",
    transition: "width 240ms ease"
  }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TodoCard, { panelPos: effPos }) });
}
var overlayMounted = false;
function ensureOverlayRoot() {
  if (overlayMounted || typeof document === "undefined") return;
  const host = document.createElement("div");
  host.id = "dsh-todo-plus-overlay";
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999;";
  document.body.appendChild(host);
  (0, import_client.createRoot)(host).render(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TodoOverlay, {}));
  overlayMounted = true;
}
var subagentBridgeApplied = false;
function apply(ctx) {
  ensureOverlayRoot();
  if (!subagentBridgeApplied) {
    subagentBridgeApplied = true;
    try {
      sessionsService = ctx.sessions ?? null;
    } catch {
      sessionsService = null;
    }
    if (sessionsService !== null) {
      let subscribed = false;
      try {
        sessionsService.list.subscribe(refreshSubagents);
        subscribed = true;
      } catch {
        sessionsService = null;
      }
      if (subscribed) {
        refreshSubagents();
        window.setInterval(() => {
          if (subagents.some((s) => s.running)) refreshSubagents();
        }, 1e3);
      }
    }
  }
  ctx.slots.inject("conversation.input.dock", () => {
    ctx.slots.register({ name: "conversation.input.dock", id: BRIDGE_ID, order: 50 }, TodoBridge);
  });
  ctx.slots.inject("conversation.session.header.actions", () => {
    ctx.slots.register({ name: "conversation.session.header.actions", id: HEADER_ACTION_ID, order: 50 }, TodoHeaderAction);
  });
}
var inject = ["slots"];
return module.exports; } });
