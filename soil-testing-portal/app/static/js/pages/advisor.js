import { apiRequest } from "../api.js";
import { t } from "../i18n/index.js";
import {
  confirmAction,
  escapeHtml,
  renderAlert,
  renderEmptyState,
  showToast,
  statusBadge,
} from "../ui.js";

export async function renderAdvisorPortal(container, user) {
  let selectedId = null;
  let statusFilter = "";

  async function load() {
    container.innerHTML = `<div class="loading-state">${escapeHtml(t("common.loading"))}</div>`;
    try {
      const res = await apiRequest("/api/consultations");
      const consultations = res.consultations || [];
      const filtered = consultations.filter((c) => !statusFilter || c.status === statusFilter);
      if (!selectedId && filtered.length) selectedId = String(filtered[0].id);

      let threadDetail = null;
      if (selectedId) {
        try {
          threadDetail = await apiRequest(`/api/consultations/${selectedId}`);
        } catch {
          threadDetail = null;
        }
      }

      container.innerHTML = `
        <header class="ledger-bar">
          <div>
            <span class="fj-step-tag">${escapeHtml(t("role.advisor"))}</span>
            <h1>${escapeHtml(t("advisor.title"))}</h1>
            <p class="page-subtitle">${escapeHtml(user.name)} &middot; ${escapeHtml(t("advisor.subtitle"))}</p>
          </div>
          <div class="ledger-counts">
            <span>${escapeHtml(t("status.OPEN"))} <strong>${consultations.filter((c) => c.status === "OPEN").length}</strong></span>
            <span>${escapeHtml(t("status.IN_REVIEW"))} <strong>${consultations.filter((c) => c.status === "IN_REVIEW").length}</strong></span>
            <span>${escapeHtml(t("status.ANSWERED"))} <strong>${consultations.filter((c) => c.status === "ANSWERED").length}</strong></span>
            <span>${escapeHtml(t("common.all"))} <strong>${consultations.length}</strong></span>
          </div>
        </header>

        <div class="advisor-workbench">
          <aside class="panel" style="padding:0;overflow:hidden;">
            <div style="padding:1rem;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
              <h2 style="font-size:1.05rem;">${escapeHtml(t("advisor.queue"))} (${filtered.length})</h2>
              <select id="adv-status-filter" aria-label="${escapeHtml(t("advisor.queue"))}" style="width:auto;min-height:36px;padding:0.25rem 0.5rem;">
                <option value="">${escapeHtml(t("common.all"))}</option>
                <option value="OPEN" ${statusFilter === "OPEN" ? "selected" : ""}>${escapeHtml(t("status.OPEN"))}</option>
                <option value="IN_REVIEW" ${statusFilter === "IN_REVIEW" ? "selected" : ""}>${escapeHtml(t("status.IN_REVIEW"))}</option>
                <option value="ANSWERED" ${statusFilter === "ANSWERED" ? "selected" : ""}>${escapeHtml(t("status.ANSWERED"))}</option>
                <option value="CLOSED" ${statusFilter === "CLOSED" ? "selected" : ""}>${escapeHtml(t("status.CLOSED"))}</option>
              </select>
            </div>
            <div>
              ${
                filtered.length
                  ? filtered
                      .map(
                        (c) => `<button type="button" class="consult-item ${String(c.id) === String(selectedId) ? "active" : ""}" data-id="${c.id}">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
                            <strong style="font-size:0.93rem;">${escapeHtml(c.subject)}</strong>
                            ${statusBadge(c.status)}
                          </div>
                          <div style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.25rem;">
                            ${escapeHtml(c.farmer_name)} &middot; ${escapeHtml(c.category)}
                          </div>
                        </button>`
                      )
                      .join("")
                  : `<div style="padding:1rem;">${renderEmptyState({ title: t("adv.emptyTitle"), message: t("adv.emptyMsg") })}</div>`
              }
            </div>
          </aside>

          <section class="panel">
            ${
              threadDetail
                ? `<div class="card-header">
                    <div>
                      <span class="fj-step-tag">${escapeHtml(threadDetail.consultation.category)}</span>
                      <h2 style="margin-top:0.2rem;">${escapeHtml(threadDetail.consultation.subject)}</h2>
                      <p style="font-size:0.86rem;color:var(--ink-muted);margin-top:0.2rem;">
                        ${escapeHtml(t("adv.farmerLabel"))}: <strong>${escapeHtml(threadDetail.consultation.farmer_name)}</strong>
                        ${threadDetail.consultation.plot_name ? ` &middot; ${escapeHtml(t("adv.plotLabel"))}: ${escapeHtml(threadDetail.consultation.plot_name)}` : ""}
                      </p>
                      ${
                        threadDetail.consultation.harvest_id
                          ? `<div class="panel-muted" style="margin-top:8px;padding:8px 12px;font-size:0.86rem;">
                              <strong>${escapeHtml(t("adv.harvestLabel"))}:</strong> ${escapeHtml(threadDetail.consultation.crop_name || "")}
                              ${threadDetail.consultation.crop_variety ? ` (${escapeHtml(threadDetail.consultation.crop_variety)})` : ""}
                              &middot; ${escapeHtml(threadDetail.consultation.harvest_quantity ?? "")} ${escapeHtml(threadDetail.consultation.harvest_unit || "")}
                              ${threadDetail.consultation.harvest_grade ? ` &middot; ${escapeHtml(threadDetail.consultation.harvest_grade)}` : ""}
                              ${threadDetail.consultation.harvest_date ? ` &middot; ${escapeHtml(t("adv.harvestedOn"))} ${escapeHtml(threadDetail.consultation.harvest_date)}` : ""}
                            </div>`
                          : ""
                      }
                      ${
                        threadDetail.consultation.pasted_report_text
                          ? `<div class="panel-muted" style="margin-top:8px;padding:8px 12px;font-size:0.85rem;">
                              <strong>${escapeHtml(t("adv.pastedReport"))}:</strong>
                              <div style="white-space:pre-wrap;margin-top:4px;color:var(--ink-muted);">${escapeHtml(threadDetail.consultation.pasted_report_text)}</div>
                            </div>`
                          : ""
                      }
                      ${
                        threadDetail.consultation.attachment_filename
                          ? `<div class="panel-muted" style="margin-top:8px;padding:8px 12px;font-size:0.85rem;display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
                              <span><strong>${escapeHtml(t("adv.uploadedPdf"))}:</strong> ${escapeHtml(threadDetail.consultation.attachment_filename)}</span>
                              <span class="action-row">
                                <a href="/api/consultations/${threadDetail.consultation.id}/attachment" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${escapeHtml(t("adv.previewPdf"))}</a>
                                <a href="/api/consultations/${threadDetail.consultation.id}/attachment?download=1" class="btn btn-secondary btn-sm">${escapeHtml(t("common.download"))}</a>
                              </span>
                            </div>`
                          : ""
                      }
                    </div>
                    ${statusBadge(threadDetail.consultation.status)}
                  </div>

                  <div class="form-stack" style="margin-bottom:1rem;">
                    ${(threadDetail.messages || [])
                      .map(
                        (m) => `<div class="panel-muted">
                          <div style="font-size:0.78rem;color:var(--ink-muted);font-weight:600;">
                            ${escapeHtml(t("role." + m.sender_role))} &middot; ${escapeHtml(m.created_at)}
                          </div>
                          <div style="margin-top:0.3rem;">${escapeHtml(m.message_text)}</div>
                        </div>`
                      )
                      .join("")}
                  </div>

                  ${
                    threadDetail.consultation.status !== "CLOSED"
                      ? `<form id="adv-reply-form" class="form-stack">
                          <div class="field">
                            <label for="adv-msg">${escapeHtml(t("adv.guidanceLabel"))}</label>
                            <textarea id="adv-msg" class="input" rows="3" required placeholder="${escapeHtml(t("adv.guidancePlaceholder"))}"></textarea>
                          </div>
                          <div class="action-row">
                            <button type="submit" class="btn btn-primary">${escapeHtml(t("adv.sendReply"))}</button>
                            <button type="button" id="adv-close" class="btn btn-secondary">${escapeHtml(t("adv.closeBtn"))}</button>
                          </div>
                        </form>`
                      : `<p style="color:var(--ink-muted);font-size:0.9rem;">${escapeHtml(t("adv.closedNote"))}</p>`
                  }`
                : renderEmptyState({
                    title: t("adv.selectTitle"),
                    message: t("adv.selectMsg"),
                  })
            }
          </section>
        </div>
      `;

      container.querySelector("#adv-status-filter").addEventListener("change", (e) => {
        statusFilter = e.target.value;
        selectedId = null;
        load();
      });

      container.querySelectorAll(".consult-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedId = btn.dataset.id;
          load();
        });
      });

      container.querySelector("#adv-reply-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await apiRequest(`/api/consultations/${selectedId}/messages`, {
            method: "POST",
            body: JSON.stringify({ message_text: container.querySelector("#adv-msg").value.trim() }),
          });
          showToast(t("adv.sentToast"));
          load();
        } catch (err) {
          showToast(err.message, "error");
        }
      });

      container.querySelector("#adv-close")?.addEventListener("click", async () => {
        const { confirmed } = await confirmAction({
          title: t("adv.closeConfirmTitle"),
          message: t("adv.closeConfirmMsg"),
          confirmLabel: t("adv.closeBtn"),
        });
        if (!confirmed) return;
        try {
          await apiRequest(`/api/consultations/${selectedId}/close`, { method: "POST", body: JSON.stringify({}) });
          showToast(t("adv.closedToast"));
          load();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    } catch (err) {
      container.innerHTML = renderAlert(err.message);
    }
  }

  await load();
}
