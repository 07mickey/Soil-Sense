import { t } from "./i18n/index.js";

export function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const ROLE_KEYS = ["farmer", "admin", "operator", "field_worker", "lab_staff", "advisor"];

export function statusBadge(status) {
  const s = String(status || "Unknown");
  const statusKey = ROLE_KEYS.includes(s) ? `role.${s}` : `status.${s}`;
  const translated = t(statusKey);
  const label = translated !== statusKey ? translated : s.replaceAll("_", " ");
  let cls = "badge";
  let iconSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="8" cy="8" r="3.5"/></svg>`;
  if (["Approved", "Completed", "ACTIVE", "Delivered", "ANSWERED", "Authorized", "AUTHORIZED", "COMPLETED", "READY"].includes(s)) {
    cls += " badge-success";
    iconSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>`;
  } else if (["Pending", "OPEN", "IN_REVIEW", "Testing", "Received", "Queued", "Printed", "Dispatched", "Collected", "In_Transit", "InTransit", "Submitted", "ESTIMATED", "DELAYED", "Scheduled"].includes(s)) {
    cls += " badge-warning";
    iconSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.5l2 1.5"/></svg>`;
  } else if (["Rejected", "SUSPENDED", "CLOSED", "FAILED", "Cancelled"].includes(s)) {
    cls += " badge-danger";
    iconSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.5M8 11h.01"/></svg>`;
  } else {
    cls += " badge-info";
  }
  return `<span class="${cls}" style="gap:5px;">${iconSvg}<span>${escapeHtml(label)}</span></span>`;
}

export function showToast(message, type = "success") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  root.innerHTML = "";
  const el = document.createElement("div");
  el.className = `alert ${type === "error" ? "alert-error" : "alert-success"}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.style.marginBottom = "0";
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    if (el.parentNode === root) el.remove();
  }, 3200);
}

export function renderSkeleton(rows = 3) {
  const lines = Array.from({ length: Math.max(1, rows) }, (_, i) =>
    `<div class="skeleton-line" style="width:${i % 2 === 0 ? "100%" : "78%"};"></div>`
  ).join("");
  return `<div class="skeleton-stack" role="status" aria-busy="true" aria-label="${escapeHtml(t("common.loading"))}">${lines}</div>`;
}

export function renderAlert(message, type = "error") {
  if (!message) return "";
  return `<div role="alert" class="alert ${type === "error" ? "alert-error" : "alert-success"}">${escapeHtml(message)}</div>`;
}

export function renderRoleBanner({ eyebrow, title, subtitle, image, imageAlt, actionHtml = "" }) {
  return `
    <section class="role-banner">
      <div class="role-banner-copy">
        <span class="fj-step-tag">${escapeHtml(eyebrow)}</span>
        <h1 style="margin:0.25rem 0 0.4rem;">${escapeHtml(title)}</h1>
        <p class="page-subtitle" style="margin-top:0;">${escapeHtml(subtitle)}</p>
        ${actionHtml ? `<div class="action-row" style="margin-top:1rem;">${actionHtml}</div>` : ""}
      </div>
      ${
        image
          ? `<div class="role-banner-media">
              <img src="${escapeHtml(image)}" alt="${escapeHtml(imageAlt || title)}" />
            </div>`
          : ""
      }
    </section>
  `;
}

export function renderSummaryStrip(items) {
  return `
    <div class="summary-strip">
      ${items
        .map(
          (item) => `<div class="summary-cell">
            <span class="summary-label">${escapeHtml(item.label)}</span>
            <strong class="summary-value">${escapeHtml(item.value)}</strong>
          </div>`
        )
        .join("")}
    </div>
  `;
}

export function renderStepProgress(steps, currentIndex) {
  return `
    <ol class="step-progress" aria-label="Form Progress">
      ${steps
        .map((label, idx) => {
          const cls = idx < currentIndex ? "is-done" : idx === currentIndex ? "is-current" : "";
          return `<li class="step-pill ${cls}"><span>0${idx + 1}</span> ${escapeHtml(label)}</li>`;
        })
        .join("")}
    </ol>
  `;
}

export function renderEmptyState({ title, message, actionHtml = "" }) {
  return `
    <div class="empty-box">
      <svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="var(--forest)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-bottom:0.5rem;opacity:0.75;">
        <path d="M24 40V22" />
        <path d="M24 24c-7 0-12-5-12-12 7 0 12 5 12 12z" />
        <path d="M24 20c7 0 12-5 12-12-7 0-12 5-12 12z" />
        <path d="M10 40h28" />
      </svg>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      ${actionHtml ? `<div style="margin-top:0.9rem;">${actionHtml}</div>` : ""}
    </div>
  `;
}

// Adapted from Magic UI Animated Circular Progress Bar (MIT)
export function renderCircularProgress({ value, max = 13, label = t("ui.stages") }) {
  const safeMax = Math.max(1, Number(max) || 13);
  const safeVal = Math.max(0, Math.min(safeMax, Number(value) || 0));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (safeVal / safeMax) * circumference;

  return `
    <div class="circ-progress" role="progressbar" aria-valuenow="${safeVal}" aria-valuemin="0" aria-valuemax="${safeMax}" aria-label="${escapeHtml(label)}">
      <svg viewBox="0 0 96 96" class="circ-progress-svg" aria-hidden="true">
        <circle class="circ-progress-track" cx="48" cy="48" r="${radius}" />
        <circle
          class="circ-progress-fill"
          cx="48"
          cy="48"
          r="${radius}"
          data-circ-progress
          data-circumference="${circumference.toFixed(2)}"
          data-target-offset="${targetOffset.toFixed(2)}"
          style="stroke-dasharray:${circumference.toFixed(2)};stroke-dashoffset:${targetOffset.toFixed(2)};"
        />
      </svg>
      <div class="circ-progress-center">
        <strong>${safeVal}/${safeMax}</strong>
        <span>${escapeHtml(label)}</span>
      </div>
    </div>
  `;
}

// Adapted from 21st.dev @robertlib/components/progress (Determinate Linear Progress)
export function renderLinearProgress({ value, max = 13, label = t("ui.journeyProgress") }) {
  const safeMax = Math.max(1, Number(max) || 13);
  const safeVal = Math.max(0, Math.min(safeMax, Number(value) || 0));
  const pct = Math.round((safeVal / safeMax) * 100);
  return `
    <div class="progress-linear">
      <div class="progress-linear-head">
        <span>${escapeHtml(label)}</span>
        <strong class="mono">${escapeHtml(t("ui.stageCount", { done: safeVal, max: safeMax, pct }))}</strong>
      </div>
      <div class="progress-linear-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-linear-fill" style="width:${pct}%;"></div>
      </div>
    </div>
  `;
}

// Adapted from Magic UI Animated List (MIT)
export function renderAnimatedList(items, renderItemHtml, emptyHtml = "") {
  if (!items || !items.length) return emptyHtml;
  return `
    <ul class="animated-list" data-anim-list>
      ${items.map((item, idx) => `<li class="animated-list-item" data-anim-list-item style="--item-idx:${idx};">${renderItemHtml(item, idx)}</li>`).join("")}
    </ul>
  `;
}

export function confirmAction({
  title = t("ui.confirmTitle"),
  message = t("ui.confirmMessage"),
  confirmLabel = t("common.confirm"),
  cancelLabel = t("common.cancel"),
  danger = false,
  inputLabel = "",
  inputPlaceholder = "",
}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", "modal-confirm-title");

    backdrop.innerHTML = `
      <div class="modal-dialog">
        <h2 id="modal-confirm-title">${escapeHtml(title)}</h2>
        <p class="modal-message">${escapeHtml(message)}</p>
        ${
          inputLabel
            ? `<div class="field" style="margin-top:0.85rem;">
                <label for="modal-confirm-input">${escapeHtml(inputLabel)}</label>
                <input id="modal-confirm-input" class="input" placeholder="${escapeHtml(inputPlaceholder)}" maxlength="500" />
              </div>`
            : ""
        }
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-modal-ok>${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    const cleanup = (confirmed) => {
      const val = backdrop.querySelector("#modal-confirm-input")?.value?.trim() || "";
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
      resolve({ confirmed, value: val });
    };

    const onKey = (e) => {
      if (e.key === "Escape") {
        cleanup(false);
        return;
      }
      if (e.key === "Tab") {
        const focusables = Array.from(
          backdrop.querySelectorAll("button, input, select, textarea, [tabindex]:not([tabindex='-1'])")
        ).filter((el) => !el.disabled);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKey);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    backdrop.querySelector("[data-modal-cancel]").addEventListener("click", () => cleanup(false));
    backdrop.querySelector("[data-modal-ok]").addEventListener("click", () => cleanup(true));

    document.body.appendChild(backdrop);
    const focusTarget = backdrop.querySelector("#modal-confirm-input") || backdrop.querySelector("[data-modal-ok]");
    focusTarget?.focus();
  });
}
