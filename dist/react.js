import { jsx as o, jsxs as p, Fragment as rr } from "react/jsx-runtime";
import { useMemo as tr, createContext as ar, useContext as nr, forwardRef as Te, createElement as J, useState as k, useRef as I, useCallback as w, useEffect as C } from "react";
const Q = "bug-reporter:open";
function or(e = {}) {
  const r = {
    channel: e.channel?.trim() || null,
    captureScreenshot: e.captureScreenshot ?? !0
  };
  window.dispatchEvent(new CustomEvent(Q, { detail: r }));
}
class P extends Error {
  code;
  status;
  constructor(r, t, a) {
    super(t), this.name = "BugReporterApiError", this.code = r, this.status = a;
  }
}
async function H(e, r) {
  const t = {};
  r.body !== void 0 && (t["Content-Type"] = "application/json"), r.accessToken && (t.Authorization = `Bearer ${r.accessToken}`);
  let a;
  try {
    a = await fetch(e, {
      method: r.method,
      headers: t,
      body: r.body === void 0 ? void 0 : JSON.stringify(r.body)
    });
  } catch {
    throw new P("network_error", "Network error. Check your connection and try again.", 0);
  }
  if (!(a.headers.get("content-type") ?? "").includes("application/json"))
    throw new P(
      "non_json_response",
      "The bug reporter API returned HTML instead of JSON. Check that /api/* is not rewritten to the SPA.",
      a.status
    );
  const l = await a.json().catch(() => null);
  if (!a.ok || !l || l.ok !== !0)
    throw new P(
      l?.code ?? "request_failed",
      l?.error ?? `Request failed with HTTP ${a.status}.`,
      a.status
    );
  return l;
}
const ir = 8 * 1024 * 1024;
class E extends Error {
  code;
  constructor(r, t) {
    super(t), this.name = "ScreenshotError", this.code = r;
  }
}
function Me(e, r) {
  const t = window.getComputedStyle(e), a = r.style;
  for (const s of Array.from(t))
    a.setProperty(s, t.getPropertyValue(s), t.getPropertyPriority(s));
  if (r instanceof HTMLImageElement && e instanceof HTMLImageElement && (r.src = e.currentSrc || e.src), r instanceof HTMLCanvasElement && e instanceof HTMLCanvasElement) {
    const s = r.getContext("2d");
    s && (r.width = e.width, r.height = e.height, s.drawImage(e, 0, 0));
  }
  r instanceof HTMLTextAreaElement && e instanceof HTMLTextAreaElement && (r.value = e.value, r.textContent = e.value), r instanceof HTMLInputElement && e instanceof HTMLInputElement && (r.value = e.value, r.setAttribute("value", e.value), e.checked && r.setAttribute("checked", "checked"));
  const l = Array.from(r.children);
  Array.from(e.children).forEach((s, i) => {
    const u = l[i];
    u && Me(s, u);
  });
}
function sr(e) {
  return new Promise((r, t) => {
    const a = new Image();
    a.decoding = "async", a.onload = () => r(a), a.onerror = () => t(new E("capture_failed", "Failed to render app capture.")), a.src = e;
  });
}
async function Pe(e) {
  const r = e ? document.getElementById(e) : document.body;
  if (!r) throw new E("capture_failed", `Capture root #${e} not found.`);
  const t = r.getBoundingClientRect(), a = Math.max(1, Math.round(t.width)), l = Math.max(1, Math.round(t.height)), s = r.cloneNode(!0);
  Me(r, s), s.setAttribute("xmlns", "http://www.w3.org/1999/xhtml"), Object.assign(s.style, {
    width: `${a}px`,
    height: `${l}px`,
    margin: "0",
    transform: "none",
    overflow: "hidden",
    background: window.getComputedStyle(document.body).backgroundColor || "#111"
  }), await document.fonts?.ready.catch(() => {
  });
  const i = `<svg xmlns="http://www.w3.org/2000/svg" width="${a}" height="${l}" viewBox="0 0 ${a} ${l}"><foreignObject x="0" y="0" width="${a}" height="${l}">${new XMLSerializer().serializeToString(s)}</foreignObject></svg>`, u = await sr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(i)}`), c = document.createElement("canvas");
  c.width = a, c.height = l;
  const n = c.getContext("2d");
  if (!n) throw new E("capture_failed", "Unable to capture app screenshot.");
  return n.drawImage(u, 0, 0, a, l), c.toDataURL("image/png");
}
async function lr() {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new E("capture_failed", "Screen capture is not supported on this device.");
  const e = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: !1 }), r = document.createElement("video");
  r.srcObject = e, r.muted = !0, r.playsInline = !0;
  try {
    await r.play(), r.readyState < 2 && await new Promise((l) => {
      r.onloadedmetadata = () => l();
    });
    const t = document.createElement("canvas");
    t.width = r.videoWidth || window.innerWidth, t.height = r.videoHeight || window.innerHeight;
    const a = t.getContext("2d");
    if (!a) throw new E("capture_failed", "Unable to read captured screenshot.");
    return a.drawImage(r, 0, 0, t.width, t.height), t.toDataURL("image/png");
  } finally {
    e.getTracks().forEach((t) => t.stop()), r.srcObject = null;
  }
}
function ze(e) {
  return e.type.startsWith("image/") ? e.size > ir ? Promise.reject(new E("too_large", "Image is larger than 8 MB.")) : new Promise((r, t) => {
    const a = new FileReader();
    a.onload = () => typeof a.result == "string" ? r(a.result) : t(new E("read_failed", "Failed to read image.")), a.onerror = () => t(new E("read_failed", "Failed to read image.")), a.readAsDataURL(e);
  }) : Promise.reject(new E("not_image", "Only image files can be attached."));
}
async function $e() {
  try {
    for (const e of await navigator.clipboard.read()) {
      const r = e.types.find((t) => t.startsWith("image/"));
      if (r) return await ze(await e.getType(r));
    }
    return null;
  } catch {
    return null;
  }
}
const De = {
  title: "Report a bug",
  subtitle: "Add enough detail to reproduce it quickly.",
  channel_hint: "Slack channel for this report",
  minimize: "Minimize and keep draft",
  drag_to_minimize: "Drag down to minimize",
  forwarding_disabled: "Slack forwarding is not configured in this build.",
  reporter: "Reporter",
  issue_type: "Issue type",
  issue_functionality: "Functionality",
  issue_design: "Design / UX",
  severity: "Severity",
  severity_critical: "Critical",
  severity_high: "High",
  severity_medium: "Medium",
  severity_low: "Low",
  fill_sample: "Fill Test Bug",
  summary_label: "Bug summary",
  summary_placeholder: "Example: Food disappears after saving a meal",
  steps_label: "Steps to reproduce",
  steps_placeholder: "Open the screen where it happens",
  expected_label: "Expected result",
  expected_placeholder: "What should have happened?",
  actual_label: "Actual result",
  actual_placeholder: "What happened instead?",
  context_label: "Extra context (optional)",
  context_placeholder: "Anything else that helps reproduce or understand it",
  discard: "Discard",
  discard_confirm: "Tap Again to Discard",
  send: "Send Report",
  send_with_fix: "Send & Request Fix",
  sending: "Sending\u2026",
  sent: "Sent to {{destination}}.",
  sent_with_fix: "Sent to {{destination}}. The fixer bot will reply in the thread with a pull request.",
  destination_slack: "Slack",
  submit_failed: "Could not send the report. Try again.",
  validation_summary: "Describe the problem in one sentence.",
  validation_steps: "Add the steps to reproduce.",
  validation_expected: "Add the expected result.",
  validation_actual: "Add the actual result.",
  ai_key_required: "Add your OpenAI API key in \u201CLet AI fix it\u201D, or choose \u201CNo AI fix\u201D.",
  screenshots: "Screenshots",
  capture: "Capture",
  capturing: "Capturing\u2026",
  upload: "Upload",
  paste: "Paste",
  paste_hint: "Paste image (Ctrl/\u2318+V)",
  screenshots_empty: "Capture the current screen, upload an image, or paste one.",
  screenshot_preparing: "Preparing screenshot\u2026",
  screenshot_preview: "Preview screenshot {{n}}",
  screenshot_remove: "Remove screenshot {{n}}",
  screenshot_close: "Close preview",
  screenshot_capture_failed: "Could not capture the screen. Upload an image instead.",
  screenshot_not_image: "Only image files can be attached.",
  screenshot_too_large: "The image is larger than 8 MB.",
  screenshot_read_failed: "Could not read the image.",
  clipboard_empty: "No image in the clipboard. Copy or capture a screenshot first.",
  ai_title: "Let AI fix it",
  ai_model: "AI model",
  ai_none: "No AI fix \u2014 just report",
  ai_pick_hint: "Pick a model to let the fixer bot open a pull request for this bug.",
  ai_pr_hint: "The fixer bot opens a GitHub pull request and posts the link in the Slack thread.",
  ai_recommended_for: "Recommended for: {{text}}",
  ai_cost: "Relative cost: {{n}} of 5",
  ai_use_screenshots: "Use screenshots as AI context (more precise, more tokens)",
  ai_bot_waking: "Waking the fixer bot\u2026",
  ai_bot_ready: "Fixer bot ready",
  ai_key_unavailable_build: "AI key management is not configured for this build.",
  key_checking: "Checking your OpenAI key\u2026",
  key_load_failed: "Could not load your AI key.",
  key_retry: "Retry",
  key_ready: "Your OpenAI key \xB7\xB7\xB7\xB7{{last4}} is ready",
  key_replace: "Replace",
  key_remove: "Remove",
  key_remove_confirm: "Tap Again to Remove",
  key_add_label: "Add your OpenAI API key to run AI fixes",
  key_new_label: "New OpenAI API key",
  key_save: "Save Key",
  key_validating: "Checking\u2026",
  key_cancel: "Cancel",
  key_help: "Validated with OpenAI, then stored encrypted. Only the fixer bot can use it, only for reports you send.",
  dev_token_label: "Developer token",
  dev_token_add: "Paste your developer token to request AI fixes",
  dev_token_save: "Save Token",
  dev_token_help: "Stored only on this device. Ask the project owner for one.",
  dev_signed_in: "Developer: {{name}}",
  dev_sign_out: "Sign Out",
  error_invalid_developer_token: "This developer token is not valid. Check it or ask for a new one.",
  error_unknown_project: "This project is not registered in the bug reporter service.",
  error_origin_not_allowed: "This website is not allowed to send reports for this project.",
  error_rate_limited: "Too many reports in a short time. Wait a minute and try again.",
  error_payload_too_large: "The report is too large. Remove some screenshots and try again.",
  error_auth_required: "Paste your developer token to use AI fixes.",
  error_developer_not_allowed: "This developer cannot request AI fixes for this project.",
  error_ai_key_missing: "Add your OpenAI API key before requesting an AI fix.",
  error_unknown_channel: "This button points to a Slack channel the server does not allow.",
  error_channel_not_configured: "No Slack channel is configured on the server.",
  error_invalid_key_format: "That does not look like an OpenAI API key (sk-\u2026).",
  error_invalid_key: "OpenAI rejected this key. Check that it is active and has API access.",
  error_key_validation_unavailable: "Could not reach OpenAI to validate the key. Try again.",
  error_not_configured: "This feature is not configured on the server.",
  error_network_error: "Network error. Check your connection and try again.",
  error_non_json_response: "The server returned an unexpected response.",
  error_slack_relay_failed: "Slack rejected the report. Try again.",
  model_gpt_5_4_mini_label: "Cheap simple fix",
  model_gpt_5_4_mini_for: "Copy, UI tweaks, small TypeScript/lint fixes",
  model_gpt_5_4_label: "Balanced bug fix",
  model_gpt_5_4_for: "Normal product bugs with a few related files",
  model_gpt_5_5_label: "Hard root-cause fix",
  model_gpt_5_5_for: "Caching, async state, storage, mobile, auth/sync",
  model_gpt_5_3_codex_label: "Codex coding pass",
  model_gpt_5_3_codex_for: "Multi-file code edits and repo-aware refactors",
  model_gpt_5_2_label: "Legacy strong fallback",
  model_gpt_5_2_for: "Use when 5.4/5.5 are unavailable",
  model_gpt_4_1_mini_label: "Lowest-cost legacy",
  model_gpt_4_1_mini_for: "Very small text or mechanical fixes only"
}, cr = {
  title: "Reportar un bug",
  subtitle: "A\xF1ade el detalle suficiente para reproducirlo r\xE1pido.",
  channel_hint: "Canal de Slack de este reporte",
  minimize: "Minimizar y guardar borrador",
  drag_to_minimize: "Desliza hacia abajo para minimizar",
  forwarding_disabled: "El env\xEDo a Slack no est\xE1 configurado en esta build.",
  reporter: "Reporta",
  issue_type: "Tipo de problema",
  issue_functionality: "Funcionalidad",
  issue_design: "Dise\xF1o / UX",
  severity: "Gravedad",
  severity_critical: "Cr\xEDtica",
  severity_high: "Alta",
  severity_medium: "Media",
  severity_low: "Baja",
  fill_sample: "Rellenar bug de prueba",
  summary_label: "Resumen del bug",
  summary_placeholder: "Ejemplo: la comida desaparece al guardar",
  steps_label: "Pasos para reproducirlo",
  steps_placeholder: "Abre la pantalla donde ocurre",
  expected_label: "Resultado esperado",
  expected_placeholder: "\xBFQu\xE9 deber\xEDa haber pasado?",
  actual_label: "Resultado real",
  actual_placeholder: "\xBFQu\xE9 pas\xF3 en su lugar?",
  context_label: "Contexto extra (opcional)",
  context_placeholder: "Cualquier cosa que ayude a reproducirlo o entenderlo",
  discard: "Descartar",
  discard_confirm: "Toca otra vez para descartar",
  send: "Enviar reporte",
  send_with_fix: "Enviar y pedir fix",
  sending: "Enviando\u2026",
  sent: "Enviado a {{destination}}.",
  sent_with_fix: "Enviado a {{destination}}. El bot responder\xE1 en el hilo con un pull request.",
  destination_slack: "Slack",
  submit_failed: "No se pudo enviar el reporte. Int\xE9ntalo de nuevo.",
  validation_summary: "Describe el problema en una frase.",
  validation_steps: "A\xF1ade los pasos para reproducirlo.",
  validation_expected: "A\xF1ade el resultado esperado.",
  validation_actual: "A\xF1ade el resultado real.",
  ai_key_required: "A\xF1ade tu API key de OpenAI en \xABDeja que la IA lo arregle\xBB o elige \xABSin fix de IA\xBB.",
  screenshots: "Capturas",
  capture: "Capturar",
  capturing: "Capturando\u2026",
  upload: "Subir",
  paste: "Pegar",
  paste_hint: "Pegar imagen (Ctrl/\u2318+V)",
  screenshots_empty: "Captura la pantalla actual, sube una imagen o pega una.",
  screenshot_preparing: "Preparando captura\u2026",
  screenshot_preview: "Ver captura {{n}}",
  screenshot_remove: "Quitar captura {{n}}",
  screenshot_close: "Cerrar vista previa",
  screenshot_capture_failed: "No se pudo capturar la pantalla. Sube una imagen.",
  screenshot_not_image: "Solo se pueden adjuntar im\xE1genes.",
  screenshot_too_large: "La imagen pesa m\xE1s de 8 MB.",
  screenshot_read_failed: "No se pudo leer la imagen.",
  clipboard_empty: "No hay ninguna imagen en el portapapeles. Copia o captura una primero.",
  ai_title: "Deja que la IA lo arregle",
  ai_model: "Modelo de IA",
  ai_none: "Sin fix de IA \u2014 solo reportar",
  ai_pick_hint: "Elige un modelo para que el bot abra un pull request con el fix.",
  ai_pr_hint: "El bot abre un pull request en GitHub y deja el enlace en el hilo de Slack.",
  ai_recommended_for: "Recomendado para: {{text}}",
  ai_cost: "Coste relativo: {{n}} de 5",
  ai_use_screenshots: "Usar capturas como contexto para la IA (m\xE1s preciso, m\xE1s tokens)",
  ai_bot_waking: "Despertando al bot\u2026",
  ai_bot_ready: "Bot listo",
  ai_key_unavailable_build: "La gesti\xF3n de API keys no est\xE1 configurada en esta build.",
  key_checking: "Comprobando tu API key de OpenAI\u2026",
  key_load_failed: "No se pudo cargar tu API key.",
  key_retry: "Reintentar",
  key_ready: "Tu API key de OpenAI \xB7\xB7\xB7\xB7{{last4}} est\xE1 lista",
  key_replace: "Cambiar",
  key_remove: "Eliminar",
  key_remove_confirm: "Toca otra vez para eliminar",
  key_add_label: "A\xF1ade tu API key de OpenAI para pedir fixes con IA",
  key_new_label: "Nueva API key de OpenAI",
  key_save: "Guardar key",
  key_validating: "Comprobando\u2026",
  key_cancel: "Cancelar",
  key_help: "Se valida con OpenAI y se guarda cifrada. Solo el bot puede usarla, y solo para tus reportes.",
  dev_token_label: "Token de developer",
  dev_token_add: "Pega tu token de developer para pedir fixes con IA",
  dev_token_save: "Guardar token",
  dev_token_help: "Se guarda solo en este dispositivo. P\xEDdeselo a quien administra el proyecto.",
  dev_signed_in: "Developer: {{name}}",
  dev_sign_out: "Cerrar sesi\xF3n",
  error_invalid_developer_token: "Este token de developer no es v\xE1lido. Rev\xEDsalo o pide uno nuevo.",
  error_unknown_project: "Este proyecto no est\xE1 registrado en el servicio de bug reports.",
  error_origin_not_allowed: "Esta web no tiene permiso para enviar reportes de este proyecto.",
  error_rate_limited: "Demasiados reportes en poco tiempo. Espera un minuto e int\xE9ntalo de nuevo.",
  error_payload_too_large: "El reporte pesa demasiado. Quita alguna captura e int\xE9ntalo de nuevo.",
  error_auth_required: "Pega tu token de developer para usar fixes con IA.",
  error_developer_not_allowed: "Este developer no puede pedir fixes con IA en este proyecto.",
  error_ai_key_missing: "A\xF1ade tu API key de OpenAI antes de pedir un fix.",
  error_unknown_channel: "Este bot\xF3n apunta a un canal de Slack que el servidor no permite.",
  error_channel_not_configured: "No hay ning\xFAn canal de Slack configurado en el servidor.",
  error_invalid_key_format: "Eso no parece una API key de OpenAI (sk-\u2026).",
  error_invalid_key: "OpenAI ha rechazado esta key. Comprueba que est\xE9 activa y tenga acceso a la API.",
  error_key_validation_unavailable: "No se pudo contactar con OpenAI para validar la key. Int\xE9ntalo de nuevo.",
  error_not_configured: "Esta funci\xF3n no est\xE1 configurada en el servidor.",
  error_network_error: "Error de red. Revisa tu conexi\xF3n e int\xE9ntalo de nuevo.",
  error_non_json_response: "El servidor devolvi\xF3 una respuesta inesperada.",
  error_slack_relay_failed: "Slack rechaz\xF3 el reporte. Int\xE9ntalo de nuevo.",
  model_gpt_5_4_mini_label: "Fix simple y barato",
  model_gpt_5_4_mini_for: "Textos, ajustes de UI, errores peque\xF1os de TypeScript/lint",
  model_gpt_5_4_label: "Fix equilibrado",
  model_gpt_5_4_for: "Bugs normales de producto con pocos archivos implicados",
  model_gpt_5_5_label: "Fix de causa ra\xEDz dif\xEDcil",
  model_gpt_5_5_for: "Cach\xE9, estado as\xEDncrono, almacenamiento, m\xF3vil, auth/sync",
  model_gpt_5_3_codex_label: "Pasada de c\xF3digo con Codex",
  model_gpt_5_3_codex_for: "Cambios en varios archivos y refactors que conocen el repo",
  model_gpt_5_2_label: "Respaldo potente heredado",
  model_gpt_5_2_for: "\xDAsalo si 5.4/5.5 no est\xE1n disponibles",
  model_gpt_4_1_mini_label: "Heredado m\xE1s barato",
  model_gpt_4_1_mini_for: "Solo textos muy peque\xF1os o cambios mec\xE1nicos"
}, dr = "bug_reporter", _e = { en: De, es: cr };
function fe(e, r) {
  return r ? e.replace(/\{\{\s*(\w+)\s*\}\}/g, (t, a) => a in r ? String(r[a]) : t) : e;
}
function ur(e) {
  return Object.prototype.hasOwnProperty.call(De, e);
}
function Re(e = "es", r) {
  const t = _e[e] ?? _e.es;
  return r ? (a, l) => r(`${dr}.${a}`, fe(t[a], l), l) : (a, l) => fe(t[a], l);
}
const Fe = ar(Re());
function pr({ locale: e, translate: r, children: t }) {
  const a = tr(() => Re(e, r), [e, r]);
  return /* @__PURE__ */ o(Fe.Provider, { value: a, children: t });
}
function W() {
  return nr(Fe);
}
function U(e, r, t) {
  if (e instanceof P || e instanceof E) {
    const a = e instanceof E ? `screenshot_${e.code}` : `error_${e.code}`;
    if (ur(a)) return r(a);
  }
  return r(t);
}
const Le = [
  { id: "gpt-5.4-mini", tier: "easy", labelKey: "model_gpt_5_4_mini_label", recommendedForKey: "model_gpt_5_4_mini_for", costLevel: 1, icon: "fast" },
  { id: "gpt-5.4", tier: "medium", labelKey: "model_gpt_5_4_label", recommendedForKey: "model_gpt_5_4_for", costLevel: 2, icon: "balanced" },
  { id: "gpt-5.5", tier: "complex", labelKey: "model_gpt_5_5_label", recommendedForKey: "model_gpt_5_5_for", costLevel: 4, icon: "deep" },
  { id: "gpt-5.3-codex", tier: "complex", labelKey: "model_gpt_5_3_codex_label", recommendedForKey: "model_gpt_5_3_codex_for", costLevel: 3, icon: "deep" },
  { id: "gpt-5.2", tier: "medium", labelKey: "model_gpt_5_2_label", recommendedForKey: "model_gpt_5_2_for", costLevel: 3, icon: "balanced" },
  { id: "gpt-4.1-mini", tier: "easy", labelKey: "model_gpt_4_1_mini_label", recommendedForKey: "model_gpt_4_1_mini_for", costLevel: 1, icon: "fast" }
], mr = {
  easy: "var(--color-success, #34c759)",
  medium: "var(--color-primary, #007aff)",
  complex: "var(--color-warning, #ff9500)"
}, br = {
  easy: "Easy fix",
  medium: "Medium fix",
  complex: "Complex fix"
};
function F(e) {
  return e ? Le.find((r) => r.id === e) ?? null : null;
}
function hr(e) {
  return br[e];
}
const M = "bug-reporter:draft:v1", Z = "bug-reporter:draft-changed", gr = ["critical", "high", "medium", "low"];
function Be(e) {
  return {
    reporter: e,
    issueType: "Functionality",
    severity: "medium",
    summary: "",
    steps: "",
    expected: "",
    actual: "",
    extraContext: "",
    screenshots: [],
    aiModel: null,
    aiUseScreenshots: !1
  };
}
function ae(e) {
  return e.split(`
`).map((t) => t.trim()).filter(Boolean).some((t) => !/^\d+[.)]?\s*$/.test(t));
}
function je(e) {
  return !(e.summary.trim() || ae(e.steps) || e.expected.trim() || e.actual.trim() || e.extraContext.trim() || e.screenshots.length);
}
function ne() {
  try {
    return typeof window > "u" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
function S(e, r = "") {
  return typeof e == "string" ? e : r;
}
function _r(e, r) {
  const t = Be(r), a = gr.find((s) => s === e.severity) ?? t.severity, l = F(S(e.aiModel))?.id ?? null;
  return {
    reporter: S(e.reporter, r) || r,
    issueType: e.issueType === "Design / UX" ? "Design / UX" : "Functionality",
    severity: a,
    summary: S(e.summary),
    steps: ae(S(e.steps)) ? S(e.steps) : "",
    expected: S(e.expected),
    actual: S(e.actual),
    extraContext: S(e.extraContext),
    screenshots: Array.isArray(e.screenshots) ? e.screenshots.filter((s) => typeof s == "string" && s.startsWith("data:image/")) : [],
    aiModel: l,
    aiUseScreenshots: l !== null && e.aiUseScreenshots === !0
  };
}
function ee() {
  window.dispatchEvent(new CustomEvent(Z));
}
function Oe(e) {
  const r = ne()?.getItem(M);
  if (!r) return null;
  try {
    const t = JSON.parse(r);
    if (!t || typeof t != "object") return null;
    const a = _r(t, e);
    return je(a) ? null : a;
  } catch {
    return null;
  }
}
function re() {
  return Oe("") !== null;
}
function fr(e) {
  const r = ne();
  if (!r) return;
  const t = r.getItem(M) !== null;
  if (je(e)) {
    r.removeItem(M), t && ee();
    return;
  }
  try {
    r.setItem(M, JSON.stringify(e));
  } catch {
    try {
      r.setItem(M, JSON.stringify({ ...e, screenshots: [] }));
    } catch {
      return;
    }
  }
  t || ee();
}
function ye() {
  const e = ne();
  !e || e.getItem(M) === null || (e.removeItem(M), ee());
}
const qe = (...e) => e.filter((r, t, a) => !!r && r.trim() !== "" && a.indexOf(r) === t).join(" ").trim();
const yr = (e) => e.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const vr = (e) => e.replace(
  /^([A-Z])|[\s-_]+(\w)/g,
  (r, t, a) => a ? a.toUpperCase() : t.toLowerCase()
);
const ve = (e) => {
  const r = vr(e);
  return r.charAt(0).toUpperCase() + r.slice(1);
};
var xr = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round"
};
const kr = (e) => {
  for (const r in e)
    if (r.startsWith("aria-") || r === "role" || r === "title")
      return !0;
  return !1;
};
const wr = Te(
  ({
    color: e = "currentColor",
    size: r = 24,
    strokeWidth: t = 2,
    absoluteStrokeWidth: a,
    className: l = "",
    children: s,
    iconNode: i,
    ...u
  }, c) => J(
    "svg",
    {
      ref: c,
      ...xr,
      width: r,
      height: r,
      stroke: e,
      strokeWidth: a ? Number(t) * 24 / Number(r) : t,
      className: qe("lucide", l),
      ...!s && !kr(u) && { "aria-hidden": "true" },
      ...u
    },
    [
      ...i.map(([n, d]) => J(n, d)),
      ...Array.isArray(s) ? s : [s]
    ]
  )
);
const v = (e, r) => {
  const t = Te(
    ({ className: a, ...l }, s) => J(wr, {
      ref: s,
      iconNode: r,
      className: qe(
        `lucide-${yr(ve(e))}`,
        `lucide-${e}`,
        a
      ),
      ...l
    })
  );
  return t.displayName = ve(e), t;
};
const Cr = [
  ["path", { d: "M12 18V5", key: "adv99a" }],
  ["path", { d: "M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4", key: "1e3is1" }],
  ["path", { d: "M17.598 6.5A3 3 0 1 0 12 5a3 3 0 1 0-5.598 1.5", key: "1gqd8o" }],
  ["path", { d: "M17.997 5.125a4 4 0 0 1 2.526 5.77", key: "iwvgf7" }],
  ["path", { d: "M18 18a4 4 0 0 0 2-7.464", key: "efp6ie" }],
  ["path", { d: "M19.967 17.483A4 4 0 1 1 12 18a4 4 0 1 1-7.967-.517", key: "1gq6am" }],
  ["path", { d: "M6 18a4 4 0 0 1-2-7.464", key: "k1g0md" }],
  ["path", { d: "M6.003 5.125a4 4 0 0 0-2.526 5.77", key: "q97ue3" }]
], Nr = v("brain", Cr);
const Ar = [
  [
    "path",
    {
      d: "M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z",
      key: "18u6gg"
    }
  ],
  ["circle", { cx: "12", cy: "13", r: "3", key: "1vg3eu" }]
], Er = v("camera", Ar);
const Sr = [["path", { d: "M20 6 9 17l-5-5", key: "1gmf2c" }]], Ke = v("check", Sr);
const Ir = [
  ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
  ["line", { x1: "12", x2: "12", y1: "8", y2: "12", key: "1pkeuh" }],
  ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16", key: "4dfq90" }]
], j = v("circle-alert", Ir);
const Tr = [
  ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
  ["path", { d: "m9 12 2 2 4-4", key: "dzmm74" }]
], Mr = v("circle-check", Tr);
const Pr = [
  ["path", { d: "M11 14h10", key: "1w8e9d" }],
  ["path", { d: "M16 4h2a2 2 0 0 1 2 2v1.344", key: "1e62lh" }],
  ["path", { d: "m17 18 4-4-4-4", key: "z2g111" }],
  ["path", { d: "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113", key: "bjbb7m" }],
  ["rect", { x: "8", y: "2", width: "8", height: "4", rx: "1", key: "ublpy" }]
], zr = v("clipboard-paste", Pr);
const $r = [
  ["line", { x1: "12", x2: "12", y1: "2", y2: "22", key: "7eqyqh" }],
  ["path", { d: "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", key: "1b0p4s" }]
], Dr = v("dollar-sign", $r);
const Rr = [
  [
    "path",
    {
      d: "M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4",
      key: "1slcih"
    }
  ]
], Fr = v("flame", Rr);
const Lr = [
  ["line", { x1: "4", x2: "20", y1: "9", y2: "9", key: "4lhtct" }],
  ["line", { x1: "4", x2: "20", y1: "15", y2: "15", key: "vyu0kd" }],
  ["line", { x1: "10", x2: "8", y1: "3", y2: "21", key: "1ggp8o" }],
  ["line", { x1: "16", x2: "14", y1: "3", y2: "21", key: "weycgp" }]
], Br = v("hash", Lr);
const jr = [
  ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
  ["path", { d: "M12 16v-4", key: "1dtifu" }],
  ["path", { d: "M12 8h.01", key: "e9boi3" }]
], Ue = v("info", jr);
const Or = [
  [
    "path",
    {
      d: "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z",
      key: "1s6t7t"
    }
  ],
  ["circle", { cx: "16.5", cy: "7.5", r: ".5", fill: "currentColor", key: "w0ekpg" }]
], qr = v("key-round", Or);
const Kr = [["path", { d: "M21 12a9 9 0 1 1-6.219-8.56", key: "13zald" }]], L = v("loader-circle", Kr);
const Ur = [
  ["path", { d: "m14 10 7-7", key: "oa77jy" }],
  ["path", { d: "M20 10h-6V4", key: "mjg0md" }],
  ["path", { d: "m3 21 7-7", key: "tjx5ai" }],
  ["path", { d: "M4 14h6v6", key: "rmj7iw" }]
], Hr = v("minimize-2", Ur);
const Wr = [
  [
    "path",
    {
      d: "m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551",
      key: "1miecu"
    }
  ]
], Vr = v("paperclip", Wr);
const Yr = [
  [
    "path",
    {
      d: "M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z",
      key: "1ffxy3"
    }
  ],
  ["path", { d: "m21.854 2.147-10.94 10.939", key: "12cjpa" }]
], Gr = v("send", Yr);
const Xr = [
  [
    "path",
    {
      d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
      key: "oel41y"
    }
  ],
  ["path", { d: "m9 12 2 2 4-4", key: "dzmm74" }]
], Jr = v("shield-check", Xr);
const Qr = [
  ["path", { d: "M7 18v-6a5 5 0 1 1 10 0v6", key: "pcx96s" }],
  [
    "path",
    { d: "M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z", key: "1b4s83" }
  ],
  ["path", { d: "M21 12h1", key: "jtio3y" }],
  ["path", { d: "M18.5 4.5 18 5", key: "g5sp9y" }],
  ["path", { d: "M2 12h1", key: "1uaihz" }],
  ["path", { d: "M12 2v1", key: "11qlp1" }],
  ["path", { d: "m4.929 4.929.707.707", key: "1i51kw" }],
  ["path", { d: "M12 12v6", key: "3ahymv" }]
], Zr = v("siren", Qr);
const et = [
  [
    "path",
    {
      d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
      key: "wmoenq"
    }
  ],
  ["path", { d: "M12 9v4", key: "juzpu7" }],
  ["path", { d: "M12 17h.01", key: "p32p05" }]
], rt = v("triangle-alert", et);
const tt = [
  ["circle", { cx: "12", cy: "8", r: "5", key: "1hypcn" }],
  ["path", { d: "M20 21a8 8 0 0 0-16 0", key: "rfgkzh" }]
], xe = v("user-round", tt);
const at = [
  ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
  ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
], He = v("x", at);
const nt = [
  [
    "path",
    {
      d: "M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z",
      key: "1xq2db"
    }
  ]
], ot = v("zap", nt), it = {
  critical: "\u{1F525}",
  high: "\u{1F6A8}",
  medium: "\u26A0\uFE0F",
  low: "\u2139\uFE0F"
};
function st(e, r) {
  const t = e.toLowerCase();
  return t.includes("planner") ? "Planner" : t.includes("settings") ? "Settings" : t.includes("profile") ? "Profile" : t.includes("scan") ? "Scan" : r;
}
function We(e) {
  return e.split(`
`).map((r) => r.trim().replace(/^\d+[.)]\s*/, "")).filter(Boolean).map((r, t) => `${t + 1}. ${r}`).join(`
`);
}
function ke(e) {
  const r = e.user?.displayName?.trim(), t = e.user?.email?.trim();
  return r && t ? r.toLowerCase() === t.toLowerCase() ? t : `${r} (${t})` : r || t || e.user?.id?.trim() || "anonymous";
}
function lt(e, r, t, a) {
  const l = it[e.severity], s = e.severity.charAt(0).toUpperCase() + e.severity.slice(1), i = We(e.steps), u = e.reporter.trim() || ke(r), c = [
    `${l} BUG \u2014 ${a}`,
    `*Severity:* ${l} ${s}`,
    `*Summary* ${e.summary.trim()}`,
    `*Type:* ${e.issueType} \xB7 *Reporter:* ${u}`
  ];
  i && c.push(`*Steps to reproduce*
${i}`), e.expected.trim() && c.push(`*Expected*
${e.expected.trim()}`), e.actual.trim() && c.push(`*Actual*
${e.actual.trim()}`), e.extraContext.trim() && c.push(`*Additional context*
${e.extraContext.trim()}`);
  const n = [
    ...(r.details ?? []).map((b) => `\u2022 ${b.label}: ${b.value}`),
    `\u2022 Page: ${t.pagePath || "unknown"} \xB7 Viewport: ${t.viewport.width}x${t.viewport.height}`,
    `\u2022 User: ${ke(r)}`
  ];
  c.push(`*Environment*
${n.join(`
`)}`);
  const d = F(e.aiModel);
  return d && c.push(
    `*AI fix:* ${hr(d.tier)} \xB7 openai \xB7 \`${d.id}\` \xB7 screenshots: ${e.aiUseScreenshots ? "yes" : "no"}`
  ), c.join(`

`);
}
function ct(e, r, t, a, l) {
  const s = st(a.pagePath, a.defaultArea), i = F(r.aiModel), u = r.expected.trim(), c = r.actual.trim();
  return {
    project: e,
    title: `BUG \u2014 ${s}`,
    summary: r.summary.trim(),
    description: lt(r, t, a, s),
    issueType: r.issueType,
    ...l ? { channel: l } : {},
    requestAiFix: i !== null,
    screenshotDataUrls: r.screenshots,
    bugFixMeta: {
      summary: r.summary.trim(),
      steps: We(r.steps),
      expected: u,
      actual: c,
      extraContext: r.extraContext.trim(),
      page: a.pagePath,
      area: s,
      issueType: r.issueType,
      acceptanceCriteria: [u, c ? `No longer reproduces: ${c}` : ""].filter(Boolean),
      evidence: { screenshots: r.screenshots.length, useScreenshotsForAi: r.aiUseScreenshots },
      aiProvider: i ? "openai" : "",
      aiTier: i?.tier ?? "",
      ...i ? { aiModel: i.id } : {},
      aiUseScreenshots: i !== null && r.aiUseScreenshots,
      severity: r.severity
    }
  };
}
function V(e, r) {
  return `${e.replace(/\/+$/, "")}${r}`;
}
function we(e, r) {
  return H(V(e, "/api/me"), { method: "GET", accessToken: r });
}
function dt(e, r, t) {
  return H(V(e, "/api/me/ai-key"), { method: "POST", accessToken: r, body: { apiKey: t } });
}
function ut(e, r) {
  return H(V(e, "/api/me/ai-key"), { method: "DELETE", accessToken: r });
}
async function pt(e, r, t) {
  const a = await H(V(e, "/api/report"), {
    method: "POST",
    accessToken: r.requestAiFix ? t : null,
    body: r
  });
  return { channel: a.channel ?? null, aiFix: a.aiFix ?? null };
}
function Ce({ id: e, label: r, placeholder: t, submitLabel: a, busyLabel: l, busy: s, disabled: i, icon: u, onSubmit: c }) {
  const [n, d] = k(""), b = i || s, g = async () => {
    !n.trim() || b || await c(n.trim()) && d("");
  };
  return /* @__PURE__ */ p("div", { style: { display: "grid", gap: "0.5rem" }, children: [
    /* @__PURE__ */ p("label", { htmlFor: e, className: "br-label br-row", style: { gap: "0.375rem", marginBottom: 0 }, children: [
      u,
      r
    ] }),
    /* @__PURE__ */ p("div", { className: "br-row", style: { flexWrap: "nowrap" }, children: [
      /* @__PURE__ */ o(
        "input",
        {
          id: e,
          type: "password",
          className: "br-field",
          value: n,
          onChange: (_) => d(_.target.value),
          onKeyDown: (_) => {
            _.key === "Enter" && (_.preventDefault(), g());
          },
          placeholder: t,
          autoComplete: "off",
          autoCapitalize: "off",
          spellCheck: !1,
          enterKeyHint: "done",
          disabled: b,
          style: { flex: 1, minWidth: 0 }
        }
      ),
      /* @__PURE__ */ p("button", { type: "button", className: "br-btn", onClick: () => {
        g();
      }, disabled: b || !n.trim(), children: [
        s ? /* @__PURE__ */ o(L, { size: 16, className: "br-spin", "aria-hidden": !0 }) : null,
        s ? l : a
      ] })
    ] })
  ] });
}
const mt = 3e3;
function Ve(e) {
  const [r, t] = k(!1), a = I(null), l = w(() => {
    a.current !== null && window.clearTimeout(a.current), a.current = null, t(!1);
  }, []);
  C(() => l, [l]);
  const s = w(() => {
    if (!r) {
      t(!0), a.current = window.setTimeout(() => t(!1), mt);
      return;
    }
    l(), e();
  }, [r, e, l]);
  return { armed: r, tap: s, disarm: l };
}
function bt({ controller: e, disabled: r, onKeyRemoved: t }) {
  const a = W(), { state: l, isMutating: s, mutationError: i } = e, [u, c] = k(!1), n = r || s, d = Ve(() => {
    e.removeKey().then((f) => {
      f && t();
    });
  }), b = i ? /* @__PURE__ */ p("p", { role: "alert", className: "br-banner br-banner--error", children: [
    /* @__PURE__ */ o(j, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }),
    /* @__PURE__ */ o("span", { children: U(i, a, "key_load_failed") })
  ] }) : null;
  if (l.phase === "idle" || l.phase === "loading")
    return /* @__PURE__ */ p("p", { role: "status", className: "br-text-caption br-muted br-row", style: { gap: "0.5rem" }, children: [
      /* @__PURE__ */ o(L, { size: 14, className: "br-spin", "aria-hidden": !0 }),
      a("key_checking")
    ] });
  if (l.phase === "unavailable")
    return /* @__PURE__ */ p("div", { className: "br-banner br-banner--error", style: { alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ p("span", { className: "br-row", style: { gap: "0.5rem" }, children: [
        /* @__PURE__ */ o(j, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }),
        U(l.error, a, "key_load_failed")
      ] }),
      /* @__PURE__ */ o("button", { type: "button", className: "br-btn", onClick: e.refresh, children: a("key_retry") })
    ] });
  if (l.phase === "no-token")
    return /* @__PURE__ */ p("div", { style: { display: "grid", gap: "0.5rem" }, children: [
      /* @__PURE__ */ o(
        Ce,
        {
          id: "bug-reporter-dev-token",
          label: a("dev_token_add"),
          placeholder: "brdev_\u2026",
          submitLabel: a("dev_token_save"),
          busyLabel: a("key_validating"),
          busy: s,
          disabled: r,
          icon: /* @__PURE__ */ o(xe, { size: 16, "aria-hidden": !0 }),
          onSubmit: e.signIn
        }
      ),
      /* @__PURE__ */ o("p", { className: "br-text-small br-muted", children: a("dev_token_help") }),
      b
    ] });
  const { developer: g, aiKey: _ } = l.session, x = !_.configured || u;
  return /* @__PURE__ */ p("div", { style: { display: "grid", gap: "0.75rem" }, children: [
    /* @__PURE__ */ p("div", { className: "br-row br-row--between", children: [
      /* @__PURE__ */ p("span", { className: "br-row br-text-caption", style: { gap: "0.375rem", fontWeight: 600 }, children: [
        /* @__PURE__ */ o(xe, { size: 16, "aria-hidden": !0 }),
        a("dev_signed_in", { name: g.name })
      ] }),
      /* @__PURE__ */ o("button", { type: "button", className: "br-btn", onClick: e.signOut, disabled: n, children: a("dev_sign_out") })
    ] }),
    _.configured && !u ? /* @__PURE__ */ p("div", { className: "br-row br-row--between", children: [
      /* @__PURE__ */ p("span", { className: "br-row", style: { gap: "0.5rem", fontSize: "0.875rem", fontWeight: 600 }, children: [
        /* @__PURE__ */ o(Jr, { size: 18, "aria-hidden": !0, style: { color: "var(--br-success)" } }),
        a("key_ready", { last4: _.last4 ?? "" })
      ] }),
      /* @__PURE__ */ p("span", { className: "br-row", children: [
        /* @__PURE__ */ o("button", { type: "button", className: "br-btn", onClick: () => c(!0), disabled: n, children: a("key_replace") }),
        /* @__PURE__ */ o("button", { type: "button", className: "br-btn br-btn--danger", onClick: d.tap, disabled: n, children: d.armed ? a("key_remove_confirm") : a("key_remove") })
      ] })
    ] }) : null,
    x ? /* @__PURE__ */ p("div", { style: { display: "grid", gap: "0.5rem" }, children: [
      /* @__PURE__ */ o(
        Ce,
        {
          id: "bug-reporter-ai-key",
          label: a(u ? "key_new_label" : "key_add_label"),
          placeholder: "sk-\u2026",
          submitLabel: a("key_save"),
          busyLabel: a("key_validating"),
          busy: s,
          disabled: r,
          icon: /* @__PURE__ */ o(qr, { size: 16, "aria-hidden": !0 }),
          onSubmit: async (f) => {
            const h = await e.saveKey(f);
            return h && c(!1), h;
          }
        }
      ),
      u ? /* @__PURE__ */ o("button", { type: "button", className: "br-btn br-btn--end", onClick: () => c(!1), disabled: n, children: a("key_cancel") }) : null,
      /* @__PURE__ */ o("p", { className: "br-text-small br-muted", children: a("key_help") })
    ] }) : null,
    b
  ] });
}
const ht = { fast: ot, balanced: Nr, deep: j };
function gt({
  aiModel: e,
  aiUseScreenshots: r,
  onModelChange: t,
  onUseScreenshotsChange: a,
  developer: l,
  serviceAvailable: s,
  onKeyRemoved: i,
  botWakeStatus: u,
  disabled: c
}) {
  const n = W(), d = F(e), b = d ? ht[d.icon] : null;
  return /* @__PURE__ */ p("section", { "aria-labelledby": "bug-reporter-ai-title", className: "br-ai", children: [
    /* @__PURE__ */ o("h3", { id: "bug-reporter-ai-title", className: "br-ai__title", children: n("ai_title") }),
    /* @__PURE__ */ p("div", { children: [
      /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-ai-model", className: "br-label", children: n("ai_model") }),
      /* @__PURE__ */ p(
        "select",
        {
          id: "bug-reporter-ai-model",
          className: "br-field",
          value: e ?? "",
          onChange: (g) => t(F(g.target.value)?.id ?? null),
          disabled: c,
          children: [
            /* @__PURE__ */ o("option", { value: "", children: n("ai_none") }),
            Le.map((g) => /* @__PURE__ */ p("option", { value: g.id, children: [
              g.id,
              " \u2014 ",
              n(g.recommendedForKey)
            ] }, g.id))
          ]
        }
      )
    ] }),
    d && b ? /* @__PURE__ */ p("div", { className: "br-model-card", style: { "--br-accent": mr[d.tier] }, children: [
      /* @__PURE__ */ p("div", { className: "br-model-card__head", children: [
        /* @__PURE__ */ p("span", { className: "br-row", style: { gap: "0.375rem" }, children: [
          /* @__PURE__ */ o("span", { className: "br-accent-icon", children: /* @__PURE__ */ o(b, { size: 16, strokeWidth: 2.25, "aria-hidden": !0 }) }),
          n(d.labelKey)
        ] }),
        /* @__PURE__ */ o("span", { className: "br-row br-muted", style: { gap: 0 }, role: "img", "aria-label": n("ai_cost", { n: d.costLevel }), children: Array.from({ length: d.costLevel }, (g, _) => /* @__PURE__ */ o(Dr, { size: 14, strokeWidth: 2.25, "aria-hidden": !0, style: { margin: "0 -2px" } }, _)) })
      ] }),
      /* @__PURE__ */ o("p", { className: "br-text-caption", children: n("ai_recommended_for", { text: n(d.recommendedForKey) }) }),
      /* @__PURE__ */ o("p", { className: "br-text-small br-muted", children: n("ai_pr_hint") })
    ] }) : /* @__PURE__ */ o("p", { className: "br-text-caption br-muted", children: n("ai_pick_hint") }),
    d ? s ? /* @__PURE__ */ o(bt, { controller: l, disabled: c, onKeyRemoved: i }) : /* @__PURE__ */ p("p", { className: "br-banner br-banner--error", children: [
      /* @__PURE__ */ o(j, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }),
      /* @__PURE__ */ o("span", { children: n("ai_key_unavailable_build") })
    ] }) : null,
    d ? /* @__PURE__ */ p("label", { className: "br-check", children: [
      /* @__PURE__ */ o("input", { type: "checkbox", checked: r, onChange: (g) => a(g.target.checked), disabled: c }),
      /* @__PURE__ */ o("span", { children: n("ai_use_screenshots") })
    ] }) : null,
    d && u !== "idle" ? /* @__PURE__ */ p("p", { role: "status", className: "br-text-caption br-row", style: { gap: "0.375rem" }, children: [
      u === "waking" ? /* @__PURE__ */ o(L, { size: 16, className: "br-spin br-muted", "aria-hidden": !0 }) : /* @__PURE__ */ o(Ke, { size: 16, strokeWidth: 2.5, "aria-hidden": !0, style: { color: "var(--br-success)" } }),
      n(u === "waking" ? "ai_bot_waking" : "ai_bot_ready")
    ] }) : null
  ] });
}
function Ne(e) {
  return e.trim() ? e.split(`
`) : [""];
}
function te(e) {
  return e.map((r, t) => `${t + 1}. ${r}`).join(`
`);
}
function Ae(e) {
  return e.trim() ? e.split(`
`).map((r) => r.replace(/^\d+\.\s*/, "")) : [""];
}
function _t(e, r) {
  return te(e).split(`
`).slice(0, r).reduce((l, s) => l + s.length + 1, 0) + `${r + 1}. `.length;
}
function ft({ id: e, value: r, onChange: t, placeholder: a }) {
  const l = I(null), [s, i] = k(() => te(Ne(r)));
  C(() => {
    i(te(Ne(r)));
  }, [r]);
  const u = (d, b) => {
    t(d.join(`
`)), window.setTimeout(() => {
      const g = _t(d, b);
      l.current?.setSelectionRange(g, g);
    }, 0);
  };
  return /* @__PURE__ */ o(
    "textarea",
    {
      ref: l,
      id: e,
      value: s,
      onChange: (d) => {
        i(d.target.value), t(Ae(d.target.value).join(`
`));
      },
      onKeyDown: (d) => {
        if (d.key !== "Enter" || d.shiftKey || d.nativeEvent.isComposing) return;
        d.preventDefault();
        const b = d.currentTarget, g = Ae(s), _ = s.slice(0, b.selectionStart).split(`
`), x = _.length - 1, f = (_[x] ?? "").match(/^\d+\.\s*/)?.[0].length ?? 0, h = (_[x] ?? "").length - f, y = g[x];
        if (y !== void 0 && h >= 0 && h <= y.length) {
          const T = [...g];
          T.splice(x, 1, y.slice(0, h), y.slice(h)), u(T, x + 1);
          return;
        }
        u([...g, ""], g.length);
      },
      placeholder: `1. ${a}`,
      rows: 4,
      className: "br-field"
    }
  );
}
function yt({ screenshots: e, onChange: r, onError: t, onPreview: a, captureRootElementId: l, isPreparing: s, disabled: i }) {
  const u = W(), c = I(null), [n, d] = k(!1), b = i || s || n, g = (h) => r([...e, h]), _ = async () => {
    d(!0);
    try {
      g(await Pe(l).catch(() => lr()));
    } catch {
      t(u("screenshot_capture_failed"));
    } finally {
      d(!1);
    }
  }, x = async (h) => {
    const y = h.target.files?.[0];
    if (h.target.value = "", !!y)
      try {
        g(await ze(y));
      } catch (T) {
        t(U(T, u, "screenshot_read_failed"));
      }
  }, f = async () => {
    const h = await $e();
    h ? g(h) : t(u("clipboard_empty"));
  };
  return /* @__PURE__ */ p("section", { "aria-labelledby": "bug-reporter-screenshots-title", className: "br-card", style: { display: "grid", gap: "0.75rem" }, children: [
    /* @__PURE__ */ p("div", { className: "br-row br-row--between", children: [
      /* @__PURE__ */ o("h3", { id: "bug-reporter-screenshots-title", className: "br-label", style: { margin: 0 }, children: u("screenshots") }),
      /* @__PURE__ */ p("div", { className: "br-row", children: [
        /* @__PURE__ */ p("button", { type: "button", className: "br-btn", onClick: _, disabled: b, children: [
          n ? /* @__PURE__ */ o(L, { size: 16, className: "br-spin", "aria-hidden": !0 }) : /* @__PURE__ */ o(Er, { size: 16, "aria-hidden": !0 }),
          u(n ? "capturing" : "capture")
        ] }),
        /* @__PURE__ */ p("button", { type: "button", className: "br-btn", onClick: () => c.current?.click(), disabled: b, children: [
          /* @__PURE__ */ o(Vr, { size: 16, "aria-hidden": !0 }),
          u("upload")
        ] }),
        /* @__PURE__ */ p("button", { type: "button", className: "br-btn", onClick: f, disabled: b, title: u("paste_hint"), children: [
          /* @__PURE__ */ o(zr, { size: 16, "aria-hidden": !0 }),
          u("paste")
        ] })
      ] })
    ] }),
    /* @__PURE__ */ o("input", { ref: c, type: "file", accept: "image/*", onChange: x, hidden: !0 }),
    e.length > 0 ? /* @__PURE__ */ o("ul", { className: "br-thumbs", children: e.map((h, y) => /* @__PURE__ */ p("li", { className: "br-thumb", children: [
      /* @__PURE__ */ o("button", { type: "button", className: "br-thumb__open", onClick: () => a(y), "aria-label": u("screenshot_preview", { n: y + 1 }), children: /* @__PURE__ */ o("img", { src: h, alt: "" }) }),
      /* @__PURE__ */ o(
        "button",
        {
          type: "button",
          className: "br-btn br-btn--icon br-thumb__remove",
          onClick: () => r(e.filter((T, O) => O !== y)),
          disabled: i,
          "aria-label": u("screenshot_remove", { n: y + 1 }),
          children: /* @__PURE__ */ o("span", { className: "br-thumb__remove-badge", children: /* @__PURE__ */ o(He, { size: 14, "aria-hidden": !0 }) })
        }
      )
    ] }, `${y}-${h.length}`)) }) : /* @__PURE__ */ p("p", { className: "br-empty", children: [
      s ? /* @__PURE__ */ o(L, { size: 16, className: "br-spin", "aria-hidden": !0, style: { flexShrink: 0 } }) : null,
      /* @__PURE__ */ o("span", { children: u(s ? "screenshot_preparing" : "screenshots_empty") })
    ] })
  ] });
}
const vt = {
  ArrowRight: (e, r) => (e + 1) % r,
  ArrowDown: (e, r) => (e + 1) % r,
  ArrowLeft: (e, r) => (e - 1 + r) % r,
  ArrowUp: (e, r) => (e - 1 + r) % r,
  Home: () => 0,
  End: (e, r) => r - 1
};
function X({ id: e, value: r, options: t, onChange: a, ariaLabelledBy: l, minItemRem: s = 6 }) {
  const i = I(null);
  return /* @__PURE__ */ o(
    "div",
    {
      ref: i,
      id: e,
      role: "radiogroup",
      "aria-labelledby": l,
      onKeyDown: (c) => {
        const n = vt[c.key], d = t.findIndex((_) => _.value === r);
        if (!n || d === -1) return;
        c.preventDefault();
        const b = t[n(d, t.length)];
        if (!b) return;
        a(b.value), i.current?.querySelectorAll('[role="radio"]')?.[t.indexOf(b)]?.focus();
      },
      className: "br-segmented",
      style: { "--br-segment-min": `${s}rem` },
      children: t.map((c) => {
        const n = c.value === r;
        return /* @__PURE__ */ p(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": n,
            tabIndex: n ? 0 : -1,
            onClick: () => a(c.value),
            className: "br-segment",
            style: c.accent ? { "--br-accent": c.accent } : void 0,
            children: [
              c.icon ? /* @__PURE__ */ o("span", { "aria-hidden": "true", className: "br-segment__icon", children: c.icon }) : null,
              /* @__PURE__ */ o("span", { children: c.label }),
              n && !c.icon ? /* @__PURE__ */ o(Ke, { size: 14, strokeWidth: 2.5, "aria-hidden": !0 }) : null
            ]
          },
          c.value
        );
      })
    }
  );
}
const xt = 9e4;
function kt(e) {
  const [r, t] = k("idle"), a = I(null), l = w(() => {
    a.current?.abort(), a.current = null, t("idle");
  }, []), s = w(() => {
    if (!e || a.current) return;
    const i = new AbortController();
    a.current = i;
    const u = window.setTimeout(() => i.abort(), xt);
    t("waking"), fetch(e, { signal: i.signal }).then((c) => {
      a.current === i && t(c.ok ? "ready" : "idle");
    }).catch(() => {
      a.current === i && t("idle");
    }).finally(() => {
      window.clearTimeout(u), a.current === i && (a.current = null);
    });
  }, [e]);
  return C(() => () => a.current?.abort(), []), { status: r, wake: s, cancel: l };
}
function wt(e, r) {
  const t = [r.displayName, r.email].filter(Boolean).join(" ").toLowerCase();
  return e.find((a) => t.includes(a.toLowerCase())) ?? e[0] ?? "";
}
function Ct(e) {
  return e.summary.trim() ? ae(e.steps) ? e.expected.trim() ? e.actual.trim() ? null : "actual" : "expected" : "steps" : "summary";
}
function Nt(e) {
  const { isOpen: r, reporters: t, user: a, initialScreenshot: l } = e, [s, i] = k(null);
  C(() => {
    if (!r) {
      i(null);
      return;
    }
    const n = wt(t, a);
    i(Oe(n) ?? Be(n));
  }, [r]);
  const u = s !== null;
  C(() => {
    !l || !u || i(
      (n) => !n || n.screenshots.includes(l) ? n : { ...n, screenshots: [l, ...n.screenshots] }
    );
  }, [l, u]), C(() => {
    s && fr(s);
  }, [s]);
  const c = w(
    (n) => i((d) => d && { ...d, ...n }),
    []
  );
  return { draft: s, update: c };
}
const oe = "bug-reporter:developer-token", At = /^brdev_[A-Za-z0-9_-]{32,128}$/;
function Ye(e) {
  return At.test(e.trim());
}
function ie() {
  try {
    return typeof window > "u" ? null : window.localStorage;
  } catch {
    return null;
  }
}
function Et() {
  const e = ie()?.getItem(oe)?.trim();
  return e && Ye(e) ? e : null;
}
function St(e) {
  ie()?.setItem(oe, e.trim());
}
function Ee() {
  ie()?.removeItem(oe);
}
const It = new P("invalid_developer_token", "Invalid developer token.", 401);
function Tt(e, r) {
  const [t, a] = k(() => Et()), [l, s] = k({ phase: "idle" }), [i, u] = k(!1), [c, n] = k(null), [d, b] = k(0);
  C(() => {
    if (!r || !e) return;
    if (!t) {
      s({ phase: "no-token" });
      return;
    }
    let f = !1;
    return s({ phase: "loading" }), we(e, t).then((h) => {
      f || s({ phase: "ready", session: h });
    }).catch((h) => {
      f || (h instanceof P && h.code === "invalid_developer_token" ? (Ee(), a(null), n(h), s({ phase: "no-token" })) : s({ phase: "unavailable", error: h }));
    }), () => {
      f = !0;
    };
  }, [r, e, t, d]);
  const g = w(
    async (f) => {
      const h = f.trim();
      if (n(null), !Ye(h))
        return n(It), !1;
      if (!e) return !1;
      u(!0);
      try {
        const y = await we(e, h);
        return St(h), a(h), s({ phase: "ready", session: y }), !0;
      } catch (y) {
        return n(y), !1;
      } finally {
        u(!1);
      }
    },
    [e]
  ), _ = w(() => {
    Ee(), a(null), n(null), s({ phase: "no-token" });
  }, []), x = w(
    async (f) => {
      if (!e || !t) return !1;
      u(!0), n(null);
      try {
        return s({ phase: "ready", session: await f(e, t) }), !0;
      } catch (h) {
        return n(h), !1;
      } finally {
        u(!1);
      }
    },
    [e, t]
  );
  return {
    state: l,
    isMutating: i,
    mutationError: c,
    signIn: g,
    signOut: _,
    saveKey: w((f) => x((h, y) => dt(h, y, f)), [x]),
    removeKey: w(() => x(ut), [x]),
    refresh: w(() => b((f) => f + 1), []),
    token: t
  };
}
const Mt = "(max-width: 639.98px)", Pt = 120, zt = 0.6;
function $t(e) {
  const [r, t] = k(0), [a, l] = k("idle"), s = I(null), i = w((n) => {
    n.button !== 0 || !window.matchMedia(Mt).matches || n.target.closest("button, a, input, select, textarea") || (n.currentTarget.setPointerCapture(n.pointerId), s.current = { pointerId: n.pointerId, startY: n.clientY, lastY: n.clientY, lastTime: n.timeStamp, velocity: 0 }, l("dragging"));
  }, []), u = w((n) => {
    const d = s.current;
    if (!d || d.pointerId !== n.pointerId) return;
    const b = Math.max(1, n.timeStamp - d.lastTime);
    d.velocity = (n.clientY - d.lastY) / b, d.lastY = n.clientY, d.lastTime = n.timeStamp, t(Math.max(0, n.clientY - d.startY));
  }, []), c = w(
    (n) => {
      const d = s.current;
      if (!d || d.pointerId !== n.pointerId) return;
      if (s.current = null, Math.max(0, n.clientY - d.startY) > Pt || d.velocity > zt) {
        l("idle"), t(0), e();
        return;
      }
      l("settling"), t(0);
    },
    [e]
  );
  return {
    offset: r,
    phase: a,
    onSettled: () => l((n) => n === "settling" ? "idle" : n),
    handlers: { onPointerDown: i, onPointerMove: u, onPointerUp: c, onPointerCancel: c }
  };
}
const Dt = 1200, Rt = [
  { value: "critical", icon: Fr, accent: "var(--color-danger, #ff3b30)" },
  { value: "high", icon: Zr, accent: "var(--color-warning, #ff9500)" },
  { value: "medium", icon: rt, accent: "var(--color-primary, #007aff)" },
  { value: "low", icon: Ue, accent: "var(--color-text-secondary, #8e8e93)" }
];
function Se(e) {
  return (typeof e == "function" ? e() : e) ?? {};
}
function Ft() {
  return `${window.location.pathname}${window.location.search}` || "/";
}
function Lt({ config: e, isOpen: r, onClose: t, channel: a, initialScreenshot: l, isPreparingScreenshot: s }) {
  const i = W(), u = e.reporters ?? [], { draft: c, update: n } = Nt({ isOpen: r, reporters: u, user: Se(e.context).user ?? {}, initialScreenshot: l }), d = F(c?.aiModel), b = Tt(e.serviceUrl, r && d !== null), g = kt(e.fixerBotHealthUrl), _ = $t(t), [x, f] = k(null), [h, y] = k(!1), [T, O] = k(!1), [z, q] = k(null), Y = I(null), se = I(null), le = w((m) => se.current?.querySelector(`#${m}`)?.focus(), []), { onFeedback: $ } = e, ce = Ve(
    w(() => {
      ye(), $?.("destructive"), t();
    }, [t, $])
  ), D = w(
    (m) => {
      f({ tone: "error", message: m }), $?.("error");
    },
    [$]
  );
  C(
    () => () => {
      Y.current !== null && window.clearTimeout(Y.current);
    },
    []
  ), C(() => {
    r && (f(null), y(!1), O(!1), q(null));
  }, [r]), C(() => {
    if (!r) return;
    const { style: m } = document.body, A = { overflow: m.overflow, overscrollBehavior: m.overscrollBehavior };
    return m.overflow = "hidden", m.overscrollBehavior = "none", () => {
      m.overflow = A.overflow, m.overscrollBehavior = A.overscrollBehavior;
    };
  }, [r]), C(() => {
    if (!r) return;
    const m = (N) => {
      N.key === "Escape" && (z !== null ? q(null) : t());
    }, A = async (N) => {
      const R = N.composedPath()[0];
      if ((R instanceof Element ? R.closest("input, textarea") : null) || !Array.from(N.clipboardData?.items ?? []).some((er) => er.type.startsWith("image/"))) return;
      N.preventDefault();
      const ge = await $e();
      ge ? n({ screenshots: [...c?.screenshots ?? [], ge] }) : D(i("clipboard_empty"));
    };
    return document.addEventListener("keydown", m), document.addEventListener("paste", A), () => {
      document.removeEventListener("keydown", m), document.removeEventListener("paste", A);
    };
  }, [r, t, n, c?.screenshots, z, D, i]);
  const { wake: de, cancel: ue } = g;
  if (C(() => {
    r && d ? de() : ue();
  }, [r, d, de, ue]), !r || !c) return null;
  const pe = b.state.phase === "ready", Ge = b.state.phase === "ready" && b.state.session.aiKey.configured, G = e.serviceUrl !== null, B = h || T, me = z === null ? null : c.screenshots[z], be = e.showSampleReport ? e.sampleReport : void 0, Xe = async (m) => {
    if (m.preventDefault(), !e.serviceUrl) return;
    const A = Ct(c);
    if (A) {
      D(i(`validation_${A}`)), le(`bug-reporter-${A}`);
      return;
    }
    if (d && !Ge) {
      D(i(pe ? "ai_key_required" : "error_auth_required")), le(pe ? "bug-reporter-ai-key" : "bug-reporter-dev-token");
      return;
    }
    f(null), y(!0);
    try {
      const N = ct(
        e.project,
        c,
        Se(e.context),
        {
          pagePath: (e.getPagePath ?? Ft)(),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          defaultArea: e.defaultArea ?? "App"
        },
        a ?? void 0
      ), R = await pt(e.serviceUrl, N, b.token);
      ye();
      const he = R.channel ? `#${R.channel}` : i("destination_slack");
      f({ tone: "success", message: i(R.aiFix ? "sent_with_fix" : "sent", { destination: he }) }), O(!0), $?.("success"), Y.current = window.setTimeout(t, Dt);
    } catch (N) {
      N instanceof P && ["ai_key_missing", "invalid_developer_token"].includes(N.code) && b.refresh(), D(U(N, i, "submit_failed"));
    } finally {
      y(!1);
    }
  }, Je = Rt.map(({ value: m, icon: A, accent: N }) => ({
    value: m,
    label: i(`severity_${m}`),
    icon: /* @__PURE__ */ o(A, { size: 16 }),
    accent: N
  })), Qe = [
    { value: "Functionality", label: i("issue_functionality") },
    { value: "Design / UX", label: i("issue_design") }
  ], Ze = ["br-dialog", _.phase === "dragging" && "br-dialog--dragging", _.phase === "settling" && "br-dialog--settling"].filter(Boolean).join(" ");
  return /* @__PURE__ */ o("div", { className: "br-root", onClick: t, children: /* @__PURE__ */ p(
    "div",
    {
      ref: se,
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "bug-reporter-title",
      className: Ze,
      style: _.offset > 0 ? { transform: `translateY(${_.offset}px)` } : void 0,
      onTransitionEnd: _.onSettled,
      onClick: (m) => m.stopPropagation(),
      children: [
        /* @__PURE__ */ o("div", { className: "br-grabber", "aria-hidden": "true", title: i("drag_to_minimize"), ..._.handlers }),
        /* @__PURE__ */ p("div", { className: "br-scroll", children: [
          /* @__PURE__ */ p("header", { className: "br-header", children: [
            /* @__PURE__ */ p("div", { style: { minWidth: 0 }, children: [
              /* @__PURE__ */ p("h2", { id: "bug-reporter-title", className: "br-title", children: [
                i("title"),
                a ? /* @__PURE__ */ p("span", { className: "br-chip", title: i("channel_hint"), children: [
                  /* @__PURE__ */ o(Br, { size: 12, "aria-hidden": !0 }),
                  a.replace(/^#/, "")
                ] }) : null
              ] }),
              /* @__PURE__ */ o("p", { className: "br-text-caption br-muted", style: { marginTop: "0.375rem" }, children: i("subtitle") }),
              e.privacy ? /* @__PURE__ */ p("p", { className: "br-text-small br-muted", style: { marginTop: "0.5rem" }, children: [
                e.privacy.notice,
                e.privacy.policyUrl ? /* @__PURE__ */ p(rr, { children: [
                  " ",
                  /* @__PURE__ */ o("a", { className: "br-link", href: e.privacy.policyUrl, target: "_blank", rel: "noopener noreferrer", children: e.privacy.policyLabel })
                ] }) : null
              ] }) : null
            ] }),
            /* @__PURE__ */ o("button", { type: "button", className: "br-btn br-btn--icon", onClick: t, "aria-label": i("minimize"), title: i("minimize"), children: /* @__PURE__ */ o(Hr, { size: 20, "aria-hidden": !0 }) })
          ] }),
          /* @__PURE__ */ p("form", { id: "bug-reporter-form", className: "br-body", onSubmit: Xe, noValidate: !0, children: [
            x ? /* @__PURE__ */ p("p", { role: x.tone === "error" ? "alert" : "status", className: `br-banner br-banner--${x.tone}`, children: [
              x.tone === "error" ? /* @__PURE__ */ o(j, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }) : /* @__PURE__ */ o(Mr, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }),
              /* @__PURE__ */ o("span", { children: x.message })
            ] }) : null,
            G ? null : /* @__PURE__ */ p("p", { className: "br-banner br-banner--info", children: [
              /* @__PURE__ */ o(Ue, { size: 16, className: "br-banner__icon", "aria-hidden": !0 }),
              /* @__PURE__ */ o("span", { children: i("forwarding_disabled") })
            ] }),
            /* @__PURE__ */ p("div", { className: "br-grid-cards", children: [
              u.length > 0 ? /* @__PURE__ */ p("div", { className: "br-card", children: [
                /* @__PURE__ */ o("span", { id: "bug-reporter-reporter-label", className: "br-section-label", children: i("reporter") }),
                /* @__PURE__ */ o(
                  X,
                  {
                    id: "bug-reporter-reporter",
                    ariaLabelledBy: "bug-reporter-reporter-label",
                    value: c.reporter,
                    onChange: (m) => n({ reporter: m }),
                    options: u.map((m) => ({ value: m, label: m }))
                  }
                )
              ] }) : null,
              /* @__PURE__ */ p("div", { className: "br-card", children: [
                /* @__PURE__ */ o("span", { id: "bug-reporter-issue-type-label", className: "br-section-label", children: i("issue_type") }),
                /* @__PURE__ */ o(
                  X,
                  {
                    id: "bug-reporter-issue-type",
                    ariaLabelledBy: "bug-reporter-issue-type-label",
                    value: c.issueType,
                    onChange: (m) => n({ issueType: m }),
                    options: Qe
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ p("div", { className: "br-card", children: [
              /* @__PURE__ */ o("span", { id: "bug-reporter-severity-label", className: "br-section-label", children: i("severity") }),
              /* @__PURE__ */ o(
                X,
                {
                  id: "bug-reporter-severity",
                  ariaLabelledBy: "bug-reporter-severity-label",
                  value: c.severity,
                  onChange: (m) => n({ severity: m }),
                  options: Je,
                  minItemRem: 6.75
                }
              )
            ] }),
            be ? /* @__PURE__ */ o(
              "button",
              {
                type: "button",
                className: "br-btn br-btn--end",
                disabled: B,
                onClick: () => {
                  n({ ...be, issueType: "Functionality", severity: "medium" }), f(null);
                },
                children: i("fill_sample")
              }
            ) : null,
            /* @__PURE__ */ p("div", { children: [
              /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-summary", className: "br-label", children: i("summary_label") }),
              /* @__PURE__ */ o(
                "input",
                {
                  id: "bug-reporter-summary",
                  className: "br-field",
                  value: c.summary,
                  onChange: (m) => n({ summary: m.target.value }),
                  placeholder: i("summary_placeholder"),
                  enterKeyHint: "next",
                  autoCapitalize: "sentences"
                }
              )
            ] }),
            /* @__PURE__ */ p("div", { children: [
              /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-steps", className: "br-label", children: i("steps_label") }),
              /* @__PURE__ */ o(ft, { id: "bug-reporter-steps", value: c.steps, onChange: (m) => n({ steps: m }), placeholder: i("steps_placeholder") })
            ] }),
            /* @__PURE__ */ o(
              yt,
              {
                screenshots: c.screenshots,
                onChange: (m) => n({ screenshots: m }),
                onError: D,
                onPreview: q,
                captureRootElementId: e.captureRootElementId,
                isPreparing: s,
                disabled: B
              }
            ),
            /* @__PURE__ */ p("div", { className: "br-grid-2", children: [
              /* @__PURE__ */ p("div", { children: [
                /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-expected", className: "br-label", children: i("expected_label") }),
                /* @__PURE__ */ o("textarea", { id: "bug-reporter-expected", className: "br-field", rows: 3, value: c.expected, onChange: (m) => n({ expected: m.target.value }), placeholder: i("expected_placeholder") })
              ] }),
              /* @__PURE__ */ p("div", { children: [
                /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-actual", className: "br-label", children: i("actual_label") }),
                /* @__PURE__ */ o("textarea", { id: "bug-reporter-actual", className: "br-field", rows: 3, value: c.actual, onChange: (m) => n({ actual: m.target.value }), placeholder: i("actual_placeholder") })
              ] })
            ] }),
            /* @__PURE__ */ p("div", { children: [
              /* @__PURE__ */ o("label", { htmlFor: "bug-reporter-context", className: "br-label", children: i("context_label") }),
              /* @__PURE__ */ o("textarea", { id: "bug-reporter-context", className: "br-field", rows: 2, value: c.extraContext, onChange: (m) => n({ extraContext: m.target.value }), placeholder: i("context_placeholder") })
            ] }),
            /* @__PURE__ */ o(
              gt,
              {
                aiModel: c.aiModel,
                aiUseScreenshots: c.aiUseScreenshots,
                onModelChange: (m) => n({ aiModel: m, aiUseScreenshots: m ? c.aiUseScreenshots : !1 }),
                onUseScreenshotsChange: (m) => n({ aiUseScreenshots: m }),
                developer: b,
                serviceAvailable: G,
                onKeyRemoved: () => $?.("destructive"),
                botWakeStatus: g.status,
                disabled: B
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ p("footer", { className: "br-footer", children: [
          /* @__PURE__ */ o("button", { type: "button", className: "br-btn br-btn--danger", onClick: ce.tap, disabled: B, children: ce.armed ? i("discard_confirm") : i("discard") }),
          /* @__PURE__ */ p("button", { type: "submit", form: "bug-reporter-form", className: "br-btn br-btn--primary", disabled: B || !G, children: [
            h ? /* @__PURE__ */ o(L, { size: 16, className: "br-spin", "aria-hidden": !0 }) : /* @__PURE__ */ o(Gr, { size: 16, "aria-hidden": !0 }),
            i(h ? "sending" : d ? "send_with_fix" : "send")
          ] })
        ] }),
        me ? /* @__PURE__ */ p("div", { className: "br-preview", role: "group", "aria-label": i("screenshot_preview", { n: (z ?? 0) + 1 }), children: [
          /* @__PURE__ */ o("div", { className: "br-preview__bar", children: /* @__PURE__ */ o("button", { type: "button", className: "br-btn br-btn--icon", onClick: () => q(null), "aria-label": i("screenshot_close"), children: /* @__PURE__ */ o(He, { size: 22, "aria-hidden": !0 }) }) }),
          /* @__PURE__ */ o("img", { className: "br-preview__image", src: me, alt: i("screenshot_preview", { n: (z ?? 0) + 1 }) })
        ] }) : null
      ]
    }
  ) });
}
const K = { isOpen: !1, channel: null, initialScreenshot: "", isPreparingScreenshot: !1 };
function Bt() {
  return new Promise((e) => requestAnimationFrame(() => requestAnimationFrame(() => e())));
}
function jt({ config: e }) {
  const [r, t] = k(K), { captureRootElementId: a } = e;
  C(() => {
    let s = 0;
    const i = async (u) => {
      const { channel: c, captureScreenshot: n } = u.detail, d = ++s;
      if (!n || re()) {
        t({ ...K, isOpen: !0, channel: c });
        return;
      }
      await Bt();
      const b = Pe(a).catch(() => "");
      t({ ...K, isOpen: !0, channel: c, isPreparingScreenshot: !0 });
      const g = await b;
      d === s && t((_) => _.isOpen ? { ..._, initialScreenshot: g, isPreparingScreenshot: !1 } : _);
    };
    return window.addEventListener(Q, i), () => window.removeEventListener(Q, i);
  }, [a]);
  const l = w(() => t(K), []);
  return /* @__PURE__ */ o(pr, { locale: e.locale, translate: e.translate, children: /* @__PURE__ */ o(
    Lt,
    {
      config: e,
      isOpen: r.isOpen,
      onClose: l,
      channel: r.channel,
      initialScreenshot: r.initialScreenshot,
      isPreparingScreenshot: r.isPreparingScreenshot
    }
  ) });
}
const Ot = '.br-root{--br-surface: var(--color-bg-secondary, #ffffff);--br-field: var(--color-bg-primary, #f2f2f2);--br-text: var(--color-text-primary, #1c1c1e);--br-muted: var(--color-neutral-500, #636366);--br-border: var(--color-border, rgba(0, 0, 0, .08));--br-border-strong: var(--color-border-strong, rgba(0, 0, 0, .12));--br-cta-bg: var(--color-bg-cta, #1c1c1e);--br-cta-text: var(--color-text-inverse, #ffffff);--br-danger: var(--color-danger, #ff3b30);--br-success: var(--color-success, #34c759);--br-info: var(--color-primary, #007aff);--br-link: var(--color-text-link, #007aff);--br-focus: var(--color-primary, #007aff);--br-disabled-opacity: var(--opacity-disabled, .4);--br-gap: .75rem;--br-radius: .875rem;position:fixed;inset:0;z-index:20000;display:flex;align-items:center;justify-content:center;padding:max(.75rem,env(safe-area-inset-top)) max(.75rem,env(safe-area-inset-right)) max(.75rem,env(safe-area-inset-bottom)) max(.75rem,env(safe-area-inset-left));background:#00000073;color:var(--br-text);font-family:var(--font-family-body, system-ui, -apple-system, sans-serif);font-size:.9375rem;line-height:1.4;animation:br-fade-in .16s ease-out}@supports (color: color-mix(in srgb,red,blue)){.br-root{--br-muted: color-mix(in srgb, var(--br-text) 70%, var(--br-surface))}}.br-root *,.br-root *:before,.br-root *:after{box-sizing:border-box}.br-dialog{position:relative;display:flex;flex-direction:column;width:min(35rem,100%);max-height:100%;overflow:hidden;background:var(--br-surface);border:1px solid var(--br-border);border-radius:1.25rem;box-shadow:var(--shadow-lg, 0 24px 60px rgb(0 0 0 / .25));animation:br-pop-in .2s ease-out}.br-dialog--dragging{transition:none}.br-dialog--settling{transition:transform .2s ease-out}.br-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}.br-grabber{display:none;flex-shrink:0;justify-content:center;align-items:center;height:2.75rem;margin-bottom:-1.25rem;position:relative;z-index:1;touch-action:none;cursor:grab}.br-grabber:before{content:"";width:2.25rem;height:.3125rem;border-radius:999px;background:var(--br-border-strong)}.br-header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--br-gap);padding:1rem 1rem .75rem 1.125rem}.br-title{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:0;font-size:1.375rem;font-weight:600;line-height:1.2}.br-chip{display:inline-flex;align-items:center;gap:.125rem;padding:.125rem .5rem;border:1px solid var(--br-border-strong);border-radius:999px;font-size:.8125rem;font-weight:600;color:var(--br-muted)}.br-body{display:grid;gap:var(--br-gap);padding:0 1.125rem 1.125rem}.br-footer{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:var(--br-gap);flex-shrink:0;padding:.75rem 1.125rem;border-top:1px solid var(--br-border);background:var(--br-surface)}.br-muted{color:var(--br-muted)}.br-text-caption{margin:0;font-size:.8125rem;line-height:1.4}.br-text-small{margin:0;font-size:.75rem;line-height:1.45}.br-label{display:block;margin-bottom:.5rem;font-size:.875rem;font-weight:600}.br-section-label{display:block;margin-bottom:.5rem;font-size:.75rem;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:var(--br-muted)}.br-link{color:var(--br-link);font-weight:600;text-decoration:underline;text-underline-offset:2px}.br-card{padding:.75rem;border-radius:var(--br-radius);background:var(--br-field)}.br-ai{display:grid;gap:var(--br-gap);padding:.875rem;border-radius:var(--br-radius);border:1px solid var(--br-border-strong);background:var(--br-field)}.br-ai__title{margin:0;font-size:.9375rem;font-weight:600}.br-model-card{display:grid;gap:.375rem;padding:.75rem;border-radius:.75rem;border:1.5px solid var(--br-accent, var(--br-border-strong));background:var(--br-surface)}.br-model-card__head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;font-size:.875rem;font-weight:600}.br-accent-icon{display:inline-flex;flex-shrink:0;color:var(--br-accent, currentColor)}.br-row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--br-gap)}.br-row--between{justify-content:space-between}.br-grid-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(13.75rem,1fr));gap:var(--br-gap)}.br-grid-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(17rem,1fr));gap:var(--br-gap)}.br-banner{display:flex;align-items:flex-start;gap:.5rem;margin:0;padding:.625rem .75rem;border-radius:.75rem;background:var(--br-field);border:1px solid var(--br-border);font-size:.875rem;line-height:1.45}.br-banner__icon{flex-shrink:0;margin-top:.125rem}.br-banner--error .br-banner__icon{color:var(--br-danger)}.br-banner--success .br-banner__icon{color:var(--br-success)}.br-banner--info .br-banner__icon{color:var(--br-info)}.br-field{width:100%;min-height:2.75rem;padding:.625rem .75rem;border:1px solid var(--br-border-strong);border-radius:.75rem;background:var(--br-surface);color:var(--br-text);font:inherit;font-size:max(16px,1rem);line-height:1.4}textarea.br-field{resize:vertical}select.br-field{cursor:pointer}.br-field::placeholder{color:var(--br-muted);opacity:1}.br-field:focus-visible,.br-btn:focus-visible,.br-segment:focus-visible,.br-thumb__open:focus-visible{outline:2px solid var(--br-focus);outline-offset:2px}.br-field:disabled{opacity:var(--br-disabled-opacity);cursor:not-allowed}.br-btn{display:inline-flex;align-items:center;justify-content:center;gap:.375rem;min-width:2.75rem;min-height:2.75rem;padding:0 .875rem;border:1px solid var(--br-border-strong);border-radius:.75rem;background:var(--br-surface);color:var(--br-text);font:inherit;font-size:.9375rem;font-weight:600;line-height:1.2;text-align:center;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .12s ease,opacity .12s ease}.br-btn:active:not(:disabled){transform:scale(.97);opacity:.8}.br-btn:disabled{opacity:var(--br-disabled-opacity);cursor:not-allowed}.br-btn--primary{border-color:transparent;background:var(--br-cta-bg);color:var(--br-cta-text)}.br-btn--danger{color:var(--br-danger)}.br-btn--icon{width:2.75rem;padding:0;border-color:transparent;background:transparent;color:var(--br-muted)}.br-btn--end{justify-self:end}.br-segmented{display:grid;grid-template-columns:repeat(auto-fit,minmax(var(--br-segment-min, 6rem),1fr));gap:.5rem}.br-segment{display:inline-flex;align-items:center;justify-content:center;gap:.375rem;min-height:2.75rem;padding:.375rem .625rem;border:1px solid var(--br-border-strong);border-radius:999px;background:var(--br-surface);color:var(--br-text);font:inherit;font-size:.8125rem;font-weight:500;line-height:1.2;text-align:center;overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .12s ease,background-color .15s ease,border-color .15s ease}.br-segment:active{transform:scale(.97)}.br-segment[aria-checked=true]{border-color:var(--br-accent, var(--br-text));box-shadow:inset 0 0 0 1px var(--br-accent, var(--br-text));font-weight:700}@supports (color: color-mix(in srgb,red,blue)){.br-segment[aria-checked=true]{background:color-mix(in srgb,var(--br-accent, var(--br-text)) 12%,var(--br-surface))}}.br-segment__icon{display:inline-flex;flex-shrink:0;color:var(--br-accent, currentColor)}.br-check{display:flex;align-items:center;gap:var(--br-gap);min-height:2.75rem;font-size:.875rem;cursor:pointer}.br-check input{width:1.375rem;height:1.375rem;flex-shrink:0;accent-color:var(--br-cta-bg)}.br-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(5.75rem,1fr));gap:var(--br-gap);margin:0;padding:0;list-style:none}.br-thumb{position:relative;aspect-ratio:4 / 3;overflow:hidden;border-radius:.75rem;border:1px solid var(--br-border);background:var(--br-surface)}.br-thumb__open{display:block;width:100%;height:100%;padding:0;border:0;background:none;cursor:zoom-in}.br-thumb__open img{display:block;width:100%;height:100%;object-fit:cover}.br-thumb__remove{position:absolute;top:0;right:0}.br-thumb__remove-badge{display:inline-flex;align-items:center;justify-content:center;width:1.5rem;height:1.5rem;border-radius:999px;background:var(--br-surface);color:var(--br-text);box-shadow:0 1px 4px #00000040}.br-empty{display:flex;align-items:center;gap:.625rem;padding:1rem;border:1px dashed var(--br-border-strong);border-radius:.75rem;font-size:.875rem;color:var(--br-muted)}.br-preview{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;background:var(--br-surface);animation:br-fade-in .16s ease-out}.br-preview__bar{display:flex;justify-content:flex-end;padding:.5rem}.br-preview__image{flex:1;min-height:0;width:100%;padding:0 1rem 1rem;object-fit:contain}.br-spin{animation:br-spin .9s linear infinite}@media(max-width:639.98px){.br-root{align-items:flex-end;padding:max(.75rem,env(safe-area-inset-top)) 0 0}.br-dialog{width:100%;border-bottom:0;border-radius:1.25rem 1.25rem 0 0;animation:br-sheet-in .28s cubic-bezier(.2,.8,.2,1)}.br-grabber{display:flex}.br-header{padding-top:.5rem;padding-left:max(1rem,env(safe-area-inset-left));padding-right:max(.5rem,env(safe-area-inset-right))}.br-body{padding-left:max(1rem,env(safe-area-inset-left));padding-right:max(1rem,env(safe-area-inset-right))}.br-footer{padding:.75rem max(1rem,env(safe-area-inset-right)) calc(.75rem + env(safe-area-inset-bottom)) max(1rem,env(safe-area-inset-left))}.br-footer .br-btn{flex:1 1 auto}}@keyframes br-fade-in{0%{opacity:0}to{opacity:1}}@keyframes br-pop-in{0%{opacity:0;transform:scale(.98)}to{opacity:1;transform:none}}@keyframes br-sheet-in{0%{transform:translateY(100%)}to{transform:none}}@keyframes br-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.br-root,.br-dialog,.br-preview{animation:none}.br-dialog--settling,.br-btn,.br-segment{transition:none}.br-btn:active:not(:disabled),.br-segment:active{transform:none}}', Ie = "bug-reporter-styles";
function qt(e) {
  const r = e instanceof Document ? e.head : e;
  if (r.querySelector(`style#${Ie}`)) return;
  const t = document.createElement("style");
  t.id = Ie, t.textContent = Ot, r.appendChild(t);
}
function Ht({ config: e }) {
  return C(() => qt(document), []), /* @__PURE__ */ o(jt, { config: e });
}
function Wt({ channel: e, captureScreenshot: r, onBeforeOpen: t, children: a, ...l }) {
  return /* @__PURE__ */ o(
    "button",
    {
      ...l,
      type: "button",
      onClick: () => {
        t?.(), or({ channel: e, captureScreenshot: r });
      },
      children: a
    }
  );
}
function Vt() {
  const [e, r] = k(re);
  return C(() => {
    const t = () => r(re());
    return window.addEventListener(Z, t), () => window.removeEventListener(Z, t);
  }, []), e;
}
export {
  Wt as BugReporterButton,
  Ht as BugReporterHost,
  or as openBugReporter,
  Vt as useHasBugReportDraft
};
//# sourceMappingURL=react.js.map
