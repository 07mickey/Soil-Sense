import { apiRequest } from "../api.js";
import { t } from "../i18n/index.js";
import {
  escapeHtml,
  renderAlert,
  renderEmptyState,
  showToast,
  statusBadge,
} from "../ui.js";

export async function renderOperatorPortal(container, user) {
  let activeTab = "onboarding";
  let searchResult = null;
  let lastClaimInfo = null;

  async function load() {
    container.innerHTML = `<div class="loading-state">${escapeHtml(t("common.loading"))}</div>`;
    try {
      const [dispatchRes, logsRes] = await Promise.all([
        apiRequest("/api/dispatch/queue"),
        apiRequest("/api/operator/audit-logs"),
      ]);
      const queue = dispatchRes.queue || [];
      const logs = logsRes.logs || logsRes.audit_logs || [];

      container.innerHTML = `
        <header class="ledger-bar">
          <div>
            <span class="fj-step-tag">${escapeHtml(t("role.operator"))}</span>
            <h1>${escapeHtml(t("operator.title"))}</h1>
            <p class="page-subtitle">${escapeHtml(user.name)} &middot; ${escapeHtml(t("operator.subtitle"))}</p>
          </div>
          <div class="ledger-counts">
            <span>${escapeHtml(t("status.Queued"))} <strong>${queue.filter((d) => d.dispatch_status === "Queued").length}</strong></span>
            <span>${escapeHtml(t("status.Printed"))} <strong>${queue.filter((d) => d.dispatch_status === "Printed").length}</strong></span>
            <span>${escapeHtml(t("status.Delivered"))} <strong>${queue.filter((d) => d.dispatch_status === "Delivered").length}</strong></span>
            <span>${escapeHtml(t("operator.tab.logs"))} <strong>${logs.length}</strong></span>
          </div>
        </header>

        <nav class="portal-tabs" aria-label="${escapeHtml(t("operator.title"))}">
          <button class="tab-btn ${activeTab === "onboarding" ? "active" : ""}" data-tab="onboarding">${escapeHtml(t("operator.tab.onboarding"))}</button>
          <button class="tab-btn ${activeTab === "dispatch" ? "active" : ""}" data-tab="dispatch">${escapeHtml(t("operator.tab.dispatch"))} (${queue.length})</button>
          <button class="tab-btn ${activeTab === "logs" ? "active" : ""}" data-tab="logs">${escapeHtml(t("operator.tab.logs"))} (${logs.length})</button>
        </nav>

        <div id="op-tab-body"></div>
      `;

      container.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.dataset.tab;
          load();
        });
      });

      const body = container.querySelector("#op-tab-body");

      if (activeTab === "onboarding") {
        body.innerHTML = `
          ${
            lastClaimInfo
              ? `<div class="alert alert-success">
                  <strong>${escapeHtml(t("op.farmerCreated"))}</strong> ${escapeHtml(lastClaimInfo.name)} (${escapeHtml(lastClaimInfo.phone)}) &mdash;
                  ${escapeHtml(t("op.claimCode"))} <code class="mono">${escapeHtml(lastClaimInfo.claim_code)}</code>
                </div>`
              : ""
          }
          <div class="operator-grid">
            <div class="panel">
              <h2 style="margin-bottom:0.5rem;">${escapeHtml(t("op.registerTitle"))}</h2>
              <form id="op-farmer-form" class="form-stack">
                <div class="field"><label for="op-name">${escapeHtml(t("op.farmerName"))} *</label><input id="op-name" class="input" required /></div>
                <div class="field"><label for="op-phone">${escapeHtml(t("op.phoneLabel"))} *</label><input id="op-phone" class="input" placeholder="+919876543210" required /></div>
                <div><button type="submit" class="btn btn-primary">${escapeHtml(t("op.createBtn"))}</button></div>
              </form>
            </div>

            <div class="panel">
              <h2 style="margin-bottom:0.5rem;">${escapeHtml(t("op.searchTitle"))}</h2>
              <form id="op-search-form" class="filter-bar">
                <input id="op-search-phone" class="input" placeholder="${escapeHtml(t("op.searchNameOrPhone"))}" required />
                <button type="submit" class="btn btn-secondary">${escapeHtml(t("common.search"))}</button>
              </form>
              ${
                searchResult
                  ? `<div class="panel-muted">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <div>
                          <strong>${escapeHtml(searchResult.name)}</strong> (<span class="mono">${escapeHtml(searchResult.phone)}</span>) &middot; #${searchResult.id}
                        </div>
                        ${statusBadge(searchResult.account_status || "ACTIVE")}
                      </div>
                      ${
                        searchResult.plots && searchResult.plots.length
                          ? `<div style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.35rem;">
                              <strong>${escapeHtml(t("op.savedPlotsLabel"))}:</strong>
                              ${searchResult.plots.map((p) => `${escapeHtml(p.plot_name)} (#${escapeHtml(p.survey_number)}, ${escapeHtml(p.area)} ${escapeHtml(p.area_unit || "Acres")})`).join(" · ")}
                            </div>`
                          : ""
                      }
                      <form id="op-book-form" class="form-stack" style="margin-top:0.75rem;">
                        <div class="field"><label for="op-land">${escapeHtml(t("op.landDetails"))} *</label><input id="op-land" class="input" required /></div>
                        <div class="field"><label for="op-addr">${escapeHtml(t("op.collectionAddress"))} *</label><input id="op-addr" class="input" required /></div>
                        <div class="form-grid-2">
                          <div class="field"><label for="op-date">${escapeHtml(t("common.date"))}</label><input id="op-date" class="input" type="date" /></div>
                          <div class="field">
                            <label for="op-pref">${escapeHtml(t("wizard.reviewPrefLabel"))}</label>
                            <select id="op-pref">
                              <option value="DIGITAL">${escapeHtml(t("wizard.digitalTitle"))}</option>
                              <option value="PHYSICAL">${escapeHtml(t("wizard.physicalTitle"))}</option>
                            </select>
                          </div>
                        </div>
                        <span class="field-hint">${escapeHtml(t("op.pendingAdminNote"))}</span>
                        <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t("op.bookBtn"))}</button>
                      </form>
                      <details style="margin-top:0.75rem;border-top:1px solid var(--border-subtle);padding-top:0.65rem;">
                        <summary style="cursor:pointer;font-weight:600;font-size:0.88rem;color:var(--forest);">${escapeHtml(t("op.addPlotTitle"))}</summary>
                        <form id="op-plot-form" class="form-grid-2" style="margin-top:0.65rem;">
                          <div class="field"><label for="op-plot-name">${escapeHtml(t("op.plotName"))} *</label><input id="op-plot-name" class="input" required /></div>
                          <div class="field"><label for="op-plot-survey">${escapeHtml(t("op.surveyNumber"))} *</label><input id="op-plot-survey" class="input" required /></div>
                          <div class="field"><label for="op-plot-area">${escapeHtml(t("op.areaAcres"))} *</label><input id="op-plot-area" class="input" type="number" step="0.1" min="0.1" required /></div>
                          <div class="field" style="justify-content:flex-end;"><button type="submit" class="btn btn-secondary btn-sm">${escapeHtml(t("op.addPlotBtn"))}</button></div>
                        </form>
                      </details>
                    </div>`
                  : `<p style="font-size:0.9rem;color:var(--ink-muted);">${escapeHtml(t("op.searchPrompt"))}</p>`
              }
            </div>
          </div>
        `;

        body.querySelector("#op-farmer-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            const name = body.querySelector("#op-name").value.trim();
            const phone = body.querySelector("#op-phone").value.trim();
            const res = await apiRequest("/api/operator/farmers", {
              method: "POST",
              body: JSON.stringify({ name, phone }),
            });
            lastClaimInfo = { name, phone, claim_code: res.claim_code || t("op.issued") };
            showToast(t("op.createdToast"));
            load();
          } catch (err) {
            showToast(err.message, "error");
          }
        });

        body.querySelector("#op-search-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            const q = body.querySelector("#op-search-phone").value.trim();
            const res = await apiRequest(`/api/operator/farmers/search?q=${encodeURIComponent(q)}`);
            searchResult = res.farmer || (res.farmers && res.farmers[0]) || null;
            if (!searchResult) showToast(t("op.notFoundToast"), "error");
            load();
          } catch (err) {
            showToast(err.message, "error");
          }
        });

        body.querySelector("#op-book-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            await apiRequest("/api/operator/appointments", {
              method: "POST",
              body: JSON.stringify({
                farmer_id: searchResult.id,
                land_details: body.querySelector("#op-land").value.trim(),
                address: body.querySelector("#op-addr").value.trim(),
                preferred_date: body.querySelector("#op-date").value || "",
                report_delivery_preference: body.querySelector("#op-pref")?.value || "DIGITAL",
              }),
            });
            showToast(t("op.bookedToast"));
            searchResult = null;
            load();
          } catch (err) {
            showToast(err.message, "error");
          }
        });

        body.querySelector("#op-plot-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            await apiRequest(`/api/operator/farmers/${searchResult.id}/plots`, {
              method: "POST",
              body: JSON.stringify({
                plot_name: body.querySelector("#op-plot-name").value.trim(),
                survey_number: body.querySelector("#op-plot-survey").value.trim(),
                area: Number(body.querySelector("#op-plot-area").value),
              }),
            });
            showToast(t("op.plotAddedToast"));
            const refreshed = await apiRequest(`/api/operator/farmers/search?phone=${encodeURIComponent(searchResult.phone)}`);
            searchResult = refreshed.farmers?.[0] || searchResult;
            load();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      } else if (activeTab === "dispatch") {
        body.innerHTML = `
          <div class="panel">
            <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("op.dispatchTitle"))}</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("op.colDispatchId"))}</th><th>${escapeHtml(t("fw.colFarmer"))}</th><th>${escapeHtml(t("op.colRecipient"))}</th><th>${escapeHtml(t("common.status"))}</th><th>${escapeHtml(t("common.actions"))}</th></tr></thead>
                <tbody>
                  ${
                    queue.length
                      ? queue
                          .map(
                            (d) => `<tr>
                              <td class="mono">#${d.dispatch_id}</td>
                              <td>${escapeHtml(d.farmer_name)}</td>
                              <td>${escapeHtml(d.recipient_name)}</td>
                              <td>${statusBadge(d.dispatch_status)}</td>
                              <td>
                                <div class="action-row">
                                  ${d.dispatch_status === "Queued" ? `<button class="btn btn-secondary btn-sm op-print" data-id="${d.dispatch_id}">${escapeHtml(t("op.markPrinted"))}</button>` : ""}
                                  ${d.dispatch_status === "Printed" ? `<button class="btn btn-primary btn-sm op-dispatch" data-id="${d.dispatch_id}">${escapeHtml(t("op.dispatchBtn"))}</button>` : ""}
                                  ${d.dispatch_status === "Dispatched" ? `<button class="btn btn-primary btn-sm op-deliver" data-id="${d.dispatch_id}">${escapeHtml(t("op.markDelivered"))}</button>` : ""}
                                </div>
                              </td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="5">${renderEmptyState({ title: t("op.dispatchEmptyTitle"), message: t("op.dispatchEmptyMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;

        body.querySelectorAll(".op-print").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await apiRequest(`/api/dispatch/${btn.dataset.id}/print`, { method: "POST", body: JSON.stringify({}) });
              showToast(t("op.printedToast"));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });

        body.querySelectorAll(".op-dispatch").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await apiRequest(`/api/dispatch/${btn.dataset.id}/dispatch`, {
                method: "POST",
                body: JSON.stringify({ courier_service: "India Post", tracking_number: `NB-${btn.dataset.id}` }),
              });
              showToast(t("op.dispatchedToast"));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });

        body.querySelectorAll(".op-deliver").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await apiRequest(`/api/dispatch/${btn.dataset.id}/deliver`, { method: "POST", body: JSON.stringify({}) });
              showToast(t("op.deliveredToast"));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });
      } else {
        body.innerHTML = `
          <div class="panel">
            <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("op.logsTitle"))}</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("op.colAction"))}</th><th>${escapeHtml(t("op.colActor"))}</th><th>${escapeHtml(t("op.colTarget"))}</th><th>${escapeHtml(t("op.colTime"))}</th></tr></thead>
                <tbody>
                  ${
                    logs.length
                      ? logs
                          .slice(0, 20)
                          .map(
                            (l) => `<tr>
                              <td class="mono">${escapeHtml(l.action)}</td>
                              <td>${escapeHtml(l.actor_name || l.actor_role || "—")}</td>
                              <td class="mono">${escapeHtml(l.target_entity_type || "")} #${escapeHtml(l.target_entity_id || "")}</td>
                              <td>${escapeHtml(l.created_at || "—")}</td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="4">${renderEmptyState({ title: t("op.logsEmptyTitle"), message: t("op.logsEmptyMsg") })}</td></tr>`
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
