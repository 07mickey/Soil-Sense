import { apiRequest } from "../api.js";
import { t } from "../i18n/index.js";
import {
  escapeHtml,
  renderAlert,
  renderEmptyState,
  showToast,
  statusBadge,
} from "../ui.js";

export async function renderFieldWorkerWorkspace(container, user) {
  let activeTab = "pending";
  let selectedVisit = null;

  async function load() {
    container.innerHTML = `<div class="loading-state">${escapeHtml(t("common.loading"))}</div>`;
    try {
      const res = await apiRequest("/api/field-worker/visits");
      const visits = res.visits || [];
      const pendingVisits = visits.filter((v) => v.visit_status !== "Completed" && v.visit_status !== "Cancelled");
      const completedVisits = visits.filter((v) => v.visit_status === "Completed");

      container.innerHTML = `
        <header class="ledger-bar">
          <div>
            <span class="fj-step-tag">${escapeHtml(t("fw.title"))}</span>
            <h1>${escapeHtml(t("fw.assignedVisits"))}</h1>
            <p class="page-subtitle">${escapeHtml(user.name)} &middot; ${escapeHtml(t("fw.subtitle"))}</p>
          </div>
          <div class="ledger-counts">
            <span>${escapeHtml(t("fw.pendingVisits"))} <strong>${pendingVisits.length}</strong></span>
            <span>${escapeHtml(t("fw.completed"))} <strong>${completedVisits.length}</strong></span>
            <span>${escapeHtml(t("fw.totalAssigned"))} <strong>${visits.length}</strong></span>
          </div>
        </header>

        <nav class="portal-tabs" aria-label="${escapeHtml(t("fw.title"))}">
          <button class="tab-btn ${activeTab === "pending" ? "active" : ""}" data-tab="pending">${escapeHtml(t("fw.tab.pending"))} (${pendingVisits.length})</button>
          <button class="tab-btn ${activeTab === "history" ? "active" : ""}" data-tab="history">${escapeHtml(t("fw.tab.completed"))} (${completedVisits.length})</button>
        </nav>

        <div id="fw-tab-body"></div>
      `;

      container.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.dataset.tab;
          selectedVisit = null;
          load();
        });
      });

      const body = container.querySelector("#fw-tab-body");

      if (activeTab === "pending") {
        body.innerHTML = `
          <aside class="fw-guide-strip" aria-label="${escapeHtml(t("fw.checklistTitle"))}">
            <img src="/static/images/soil-sample.jpg" alt="Composite soil core sampling in the field" />
            <div>
              <strong>${escapeHtml(t("fw.checklistTitle"))}</strong>
              <ol>
                <li>${escapeHtml(t("fw.check1"))}</li>
                <li>${escapeHtml(t("fw.check2"))}</li>
                <li>${escapeHtml(t("fw.check3"))}</li>
              </ol>
            </div>
          </aside>
          <div class="panel">
            <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("fw.queueTitle"))}</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("fw.colVisit"))}</th><th>${escapeHtml(t("fw.colFarmer"))}</th><th>${escapeHtml(t("fw.colLandPlot"))}</th><th>${escapeHtml(t("fw.colScheduled"))}</th><th>${escapeHtml(t("common.status"))}</th><th>${escapeHtml(t("common.actions"))}</th></tr></thead>
                <tbody>
                  ${
                    pendingVisits.length
                      ? pendingVisits
                          .map(
                            (v) => `<tr>
                              <td class="mono">#${v.visit_id}</td>
                              <td><strong>${escapeHtml(v.farmer_name)}</strong><br><small class="mono">${escapeHtml(v.farmer_phone || "")}</small></td>
                              <td>${escapeHtml(v.land_details || "—")}${v.survey_number ? `<br><small class="mono">${escapeHtml(t("fw.surveyPrefix"))}: ${escapeHtml(v.survey_number)}</small>` : ""}</td>
                              <td>${escapeHtml(v.scheduled_date || "—")}<br><small class="mono">${escapeHtml(v.scheduled_slot || "")}</small></td>
                              <td>${statusBadge(v.visit_status)}</td>
                              <td>
                                <button type="button" class="btn btn-primary btn-sm fw-open-collect" data-id="${v.visit_id}">${escapeHtml(t("fw.logCollection"))}</button>
                              </td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="6">${renderEmptyState({ title: t("fw.emptyPendingTitle"), message: t("fw.emptyPendingMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>

          ${
            selectedVisit
              ? `<div class="panel">
                  <h2 style="margin-bottom:0.35rem;">${escapeHtml(t("fw.recordTitle", { id: selectedVisit.visit_id }))}</h2>
                  <p class="page-subtitle" style="margin-bottom:0.75rem;">${escapeHtml(t("fw.colFarmer"))}: <strong>${escapeHtml(selectedVisit.farmer_name)}</strong> &middot; ${escapeHtml(selectedVisit.land_details || "")}</p>
                  <form id="fw-collect-form" class="form-grid-2">
                    <div class="field">
                      <label for="fw-depth">${escapeHtml(t("fw.depthLabel"))} *</label>
                      <input id="fw-depth" class="input" type="number" step="0.5" min="1" max="300" value="15" required />
                    </div>
                    <div class="field">
                      <label for="fw-appearance">${escapeHtml(t("fw.appearanceLabel"))} *</label>
                      <input id="fw-appearance" class="input" required placeholder="${escapeHtml(t("fw.appearancePlaceholder"))}" />
                    </div>
                    <div class="field">
                      <label for="fw-survey">${escapeHtml(t("fw.surveyLabel"))}</label>
                      <input id="fw-survey" class="input" value="${escapeHtml(selectedVisit.survey_number || "")}" placeholder="e.g. SY-104/2" />
                    </div>
                    <div class="field">
                      <label for="fw-notes">${escapeHtml(t("fw.notesLabel"))}</label>
                      <input id="fw-notes" class="input" placeholder="${escapeHtml(t("fw.notesPlaceholder"))}" />
                    </div>
                    <div class="field" style="grid-column:1/-1;display:flex;gap:0.65rem;">
                      <button id="fw-submit-btn" type="submit" class="btn btn-primary">${escapeHtml(t("fw.confirmBtn"))}</button>
                      <button id="fw-cancel-btn" type="button" class="btn btn-secondary">${escapeHtml(t("common.cancel"))}</button>
                    </div>
                  </form>
                </div>`
              : ""
          }
        `;

        body.querySelectorAll(".fw-open-collect").forEach((btn) => {
          btn.addEventListener("click", () => {
            selectedVisit = pendingVisits.find((v) => String(v.visit_id) === String(btn.dataset.id)) || null;
            load();
          });
        });

        body.querySelector("#fw-cancel-btn")?.addEventListener("click", () => {
          selectedVisit = null;
          load();
        });

        body.querySelector("#fw-collect-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const submitBtn = body.querySelector("#fw-submit-btn");
          submitBtn.disabled = true;
          submitBtn.textContent = t("fw.recordingBtn");
          try {
            const resCollect = await apiRequest(`/api/field-worker/visits/${selectedVisit.visit_id}/collect`, {
              method: "POST",
              body: JSON.stringify({
                sampling_depth_cm: Number(body.querySelector("#fw-depth").value),
                soil_appearance: body.querySelector("#fw-appearance").value.trim(),
                survey_number: body.querySelector("#fw-survey").value.trim(),
                worker_notes: body.querySelector("#fw-notes").value.trim(),
              }),
            });
            showToast(t("fw.collectedToast", { code: resCollect.sample_code || "" }));
            selectedVisit = null;
            load();
          } catch (err) {
            showToast(err.message, "error");
            submitBtn.disabled = false;
            submitBtn.textContent = t("fw.confirmBtn");
          }
        });
      } else {
        body.innerHTML = `
          <div class="panel">
            <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("fw.historyTitle"))}</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("fw.colVisit"))}</th><th>${escapeHtml(t("fw.colSampleCode"))}</th><th>${escapeHtml(t("fw.colFarmer"))}</th><th>${escapeHtml(t("fw.colLandPlot"))}</th><th>${escapeHtml(t("fw.colSampleStatus"))}</th><th>${escapeHtml(t("fw.colCollectedAt"))}</th></tr></thead>
                <tbody>
                  ${
                    completedVisits.length
                      ? completedVisits
                          .map(
                            (v) => `<tr>
                              <td class="mono">#${v.visit_id}</td>
                              <td class="mono"><strong>${escapeHtml(v.sample_code || "—")}</strong></td>
                              <td>${escapeHtml(v.farmer_name)}</td>
                              <td>${escapeHtml(v.land_details || "—")}</td>
                              <td>${statusBadge(v.sample_status || "In_Transit")}</td>
                              <td class="mono" style="font-size:0.82rem;">${escapeHtml(v.completed_at || "—")}</td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="6">${renderEmptyState({ title: t("fw.emptyHistoryTitle"), message: t("fw.emptyHistoryMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
      }
    } catch (err) {
      container.innerHTML = renderAlert(err.message);
    }
  }

  await load();
}
