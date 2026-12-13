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

export async function renderAdminPortal(container, user) {
  let activeTab = "appointments";
  let apptFilter = "";
  let farmerSearch = "";

  async function load() {
    container.innerHTML = `<div class="loading-state">${escapeHtml(t("common.loading"))}</div>`;
    try {
      const [apptsRes, farmersRes, workersRes, dispatchRes, reviewRes] = await Promise.all([
        apiRequest("/api/admin/appointments"),
        apiRequest("/api/admin/farmers"),
        apiRequest("/api/admin/field-workers"),
        apiRequest("/api/dispatch/queue"),
        apiRequest("/api/admin/reports/review").catch(() => ({ reports: [] })),
      ]);
      const appointments = apptsRes.appointments || [];
      const farmers = farmersRes.data?.farmers || farmersRes.farmers || [];
      const workers = workersRes.field_workers || [];
      const queue = dispatchRes.queue || [];
      const reviewReports = reviewRes.reports || [];
      const pendingReviewCount = reviewReports.filter((r) => r.approval_status === "Pending_Review").length;

      container.innerHTML = `
        <header class="ledger-bar">
          <div>
            <span class="fj-step-tag">${escapeHtml(t("role.admin"))}</span>
            <h1>${escapeHtml(t("admin.title"))}</h1>
            <p class="page-subtitle">${escapeHtml(user.name)} &middot; ${escapeHtml(t("admin.subtitle"))}</p>
          </div>
          <div class="action-row">
            <div class="ledger-counts">
              <span>${escapeHtml(t("admin.farmersCount"))} <strong>${farmers.length}</strong></span>
              <span>${escapeHtml(t("admin.pendingCount"))} <strong>${appointments.filter((a) => a.status === "Pending").length}</strong></span>
              <span>${escapeHtml(t("admin.approvedCount"))} <strong>${appointments.filter((a) => a.status === "Approved").length}</strong></span>
              <span>${escapeHtml(t("admin.completedCount"))} <strong>${appointments.filter((a) => a.status === "Completed").length}</strong></span>
              <span>${escapeHtml(t("admin.dispatchCount"))} <strong>${queue.length}</strong></span>
            </div>
          </div>
        </header>

        <nav class="portal-tabs" aria-label="${escapeHtml(t("admin.title"))}">
          <button class="tab-btn ${activeTab === "appointments" ? "active" : ""}" data-tab="appointments">${escapeHtml(t("admin.tab.requests"))} (${appointments.length})</button>
          <button class="tab-btn ${activeTab === "review" ? "active" : ""}" data-tab="review">${escapeHtml(t("admin.tab.reports"))} (${pendingReviewCount})</button>
          <button class="tab-btn ${activeTab === "farmers" ? "active" : ""}" data-tab="farmers">${escapeHtml(t("admin.tab.farmers"))} (${farmers.length})</button>
          <button class="tab-btn ${activeTab === "dispatch" ? "active" : ""}" data-tab="dispatch">${escapeHtml(t("admin.tab.dispatch"))} (${queue.length})</button>
        </nav>

        <div id="admin-tab-body"></div>
      `;

      container.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.dataset.tab;
          load();
        });
      });

      const body = container.querySelector("#admin-tab-body");

      if (activeTab === "appointments") {
        const workerOpts = workers.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join("");
        const filteredAppts = appointments.filter((a) => !apptFilter || a.status === apptFilter);

        body.innerHTML = `
          <div class="panel">
            <div class="card-header">
              <h2>${escapeHtml(t("admin.apptsTitle"))}</h2>
              <select id="admin-appt-filter" aria-label="${escapeHtml(t("admin.apptsTitle"))}" style="width:auto;min-width:170px;">
                <option value="">${escapeHtml(t("admin.allStatuses"))}</option>
                <option value="Pending" ${apptFilter === "Pending" ? "selected" : ""}>${escapeHtml(t("status.Pending"))}</option>
                <option value="Approved" ${apptFilter === "Approved" ? "selected" : ""}>${escapeHtml(t("status.Approved"))}</option>
                <option value="Completed" ${apptFilter === "Completed" ? "selected" : ""}>${escapeHtml(t("status.Completed"))}</option>
                <option value="Rejected" ${apptFilter === "Rejected" ? "selected" : ""}>${escapeHtml(t("status.Rejected"))}</option>
              </select>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("admin.colId"))}</th><th>${escapeHtml(t("fw.colFarmer"))}</th><th>${escapeHtml(t("admin.colPreferredDate"))}</th><th>${escapeHtml(t("common.status"))}</th><th>${escapeHtml(t("admin.colActions"))}</th></tr></thead>
                <tbody>
                  ${
                    filteredAppts.length
                      ? filteredAppts
                          .map(
                            (a) => `<tr>
                              <td class="mono">#${a.id}</td>
                              <td><strong>${escapeHtml(a.farmer_name)}</strong><br><small class="mono">${escapeHtml(a.farmer_phone)}</small></td>
                              <td>${escapeHtml(a.preferred_date)}<br><small style="color:var(--ink-muted)">${escapeHtml(a.preferred_time || "")}</small></td>
                              <td>${statusBadge(a.status)}</td>
                              <td>
                                <div class="action-row">
                                  ${a.status === "Pending" ? `<button class="btn btn-primary btn-sm act-status" data-id="${a.id}" data-status="Approved">${escapeHtml(t("admin.approveBtn"))}</button>
                                    <button class="btn btn-danger btn-sm act-status" data-id="${a.id}" data-status="Rejected">${escapeHtml(t("admin.rejectBtn"))}</button>` : ""}
                                  ${a.status === "Approved" ? `<button class="btn btn-primary btn-sm act-status" data-id="${a.id}" data-status="Completed">${escapeHtml(t("admin.completeBtn"))}</button>
                                    <select class="assign-sel" data-id="${a.id}" aria-label="${escapeHtml(t("admin.scheduleVisit"))} #${a.id}" style="width:auto;min-height:36px;padding:0.25rem 0.5rem;"><option value="">${escapeHtml(t("admin.assignWorkerPlaceholder"))}</option>${workerOpts}</select>` : ""}
                                </div>
                              </td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="5">${renderEmptyState({ title: t("admin.emptyApptsTitle"), message: t("admin.emptyApptsMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;

        body.querySelector("#admin-appt-filter").addEventListener("change", (e) => {
          apptFilter = e.target.value;
          load();
        });

        body.querySelectorAll(".act-status").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const targetStatus = btn.dataset.status;
            let payload = { status: targetStatus };
            if (targetStatus === "Rejected") {
              const { confirmed, value } = await confirmAction({
                title: t("admin.rejectApptTitle", { id: btn.dataset.id }),
                message: t("admin.rejectApptMsg"),
                confirmLabel: t("admin.rejectBtn"),
                danger: true,
                inputLabel: t("admin.rejectReasonOptional"),
                inputPlaceholder: t("admin.rejectReasonPlaceholder"),
              });
              if (!confirmed) return;
              if (value) payload.rejection_reason = value;
            }
            try {
              await apiRequest(`/api/admin/appointments/${btn.dataset.id}/status`, {
                method: "PATCH",
                body: JSON.stringify(payload),
              });
              showToast(t("admin.apptUpdatedToast", { id: btn.dataset.id }));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });

        body.querySelectorAll(".assign-sel").forEach((sel) => {
          sel.addEventListener("change", async () => {
            if (!sel.value) return;
            try {
              await apiRequest(`/api/admin/appointments/${sel.dataset.id}/assign`, {
                method: "POST",
                body: JSON.stringify({ worker_id: Number(sel.value) }),
              });
              showToast(t("admin.workerAssignedToast", { id: sel.dataset.id }));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });
      } else if (activeTab === "review") {
        body.innerHTML = `
          <div class="panel">
            <div class="card-header">
              <h2>${escapeHtml(t("admin.reviewTitle"))}</h2>
              <span style="font-size:0.85rem;color:var(--ink-muted);">${escapeHtml(t("admin.reviewSub"))}</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("admin.colReport"))}</th><th>${escapeHtml(t("admin.colFarmerRequest"))}</th><th>${escapeHtml(t("admin.colDelivery"))}</th><th>${escapeHtml(t("common.status"))}</th><th>${escapeHtml(t("admin.colActions"))}</th></tr></thead>
                <tbody>
                  ${
                    reviewReports.length
                      ? reviewReports
                          .map((r) => {
                            const isPending = r.approval_status === "Pending_Review";
                            return `<tr>
                              <td>
                                <strong>${escapeHtml(r.original_filename || "soil-report.pdf")}</strong>
                                ${r.lab_notes ? `<div style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(t("admin.labNotePrefix"))}: ${escapeHtml(r.lab_notes)}</div>` : ""}
                              </td>
                              <td>
                                <strong>${escapeHtml(r.farmer_name || t("role.farmer"))}</strong>
                                <div style="font-size:0.82rem;color:var(--ink-muted);">${escapeHtml(t("lab.requestPrefix"))} #${escapeHtml(r.appointment_id)}</div>
                              </td>
                              <td><span class="mono">${escapeHtml(r.report_delivery_preference || "PHYSICAL")}</span></td>
                              <td>
                                ${statusBadge(r.approval_status)}
                                ${r.rejection_reason ? `<div style="font-size:0.8rem;color:var(--danger);margin-top:0.2rem;">${escapeHtml(r.rejection_reason)}</div>` : ""}
                              </td>
                              <td>
                                <div class="action-row">
                                  <a href="/api/appointments/${r.appointment_id}/report/download" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${escapeHtml(t("adv.previewPdf"))}</a>
                                  ${
                                    isPending
                                      ? `<button type="button" class="btn btn-primary btn-sm approve-report-btn" data-id="${r.id}">${escapeHtml(t("admin.approvePublishBtn"))}</button>
                                         <button type="button" class="btn btn-danger btn-sm reject-report-btn" data-id="${r.id}">${escapeHtml(t("admin.rejectBtn"))}</button>`
                                      : ""
                                  }
                                </div>
                              </td>
                            </tr>`;
                          })
                          .join("")
                      : `<tr><td colspan="5">${renderEmptyState({ title: t("admin.emptyReportsTitle"), message: t("admin.emptyReportsMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;

        body.querySelectorAll(".approve-report-btn").forEach((btn) => {
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              await apiRequest(`/api/admin/reports/${btn.dataset.id}/approve`, {
                method: "POST",
                body: JSON.stringify({}),
              });
              showToast(t("admin.reportApprovedToast"));
              load();
            } catch (err) {
              showToast(err.message, "error");
              btn.disabled = false;
            }
          });
        });

        body.querySelectorAll(".reject-report-btn").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const { confirmed, value } = await confirmAction({
              title: t("admin.rejectReportTitle", { id: btn.dataset.id }),
              message: t("admin.rejectReportMsg"),
              confirmLabel: t("admin.rejectReport"),
              danger: true,
              inputLabel: t("admin.rejectReasonRequired"),
              inputPlaceholder: t("admin.rejectReportPlaceholder"),
            });
            if (!confirmed) return;
            const reason = (value || "").trim();
            if (!reason) {
              showToast(t("admin.reasonRequiredToast"), "error");
              return;
            }
            try {
              await apiRequest(`/api/admin/reports/${btn.dataset.id}/reject`, {
                method: "POST",
                body: JSON.stringify({ rejection_reason: reason }),
              });
              showToast(t("admin.reportReturnedToast"));
              load();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });
      } else if (activeTab === "farmers") {
        const filteredFarmers = farmers.filter(
          (f) => !farmerSearch || (f.name || "").toLowerCase().includes(farmerSearch) || (f.phone || "").includes(farmerSearch)
        );
        body.innerHTML = `
          <div class="panel">
            <div class="card-header">
              <h2>${escapeHtml(t("admin.farmersTitle"))}</h2>
              <input id="admin-farmer-search" class="input" type="search" placeholder="${escapeHtml(t("admin.searchFarmersPlaceholder"))}" value="${escapeHtml(farmerSearch)}" style="max-width:260px;" />
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("admin.colId"))}</th><th>${escapeHtml(t("admin.colName"))}</th><th>${escapeHtml(t("op.phoneLabel"))}</th><th>${escapeHtml(t("admin.colRequests"))}</th><th>${escapeHtml(t("admin.colJoined"))}</th></tr></thead>
                <tbody>
                  ${
                    filteredFarmers.length
                      ? filteredFarmers
                          .map(
                            (f) => `<tr>
                              <td class="mono">#${f.id}</td>
                              <td><strong>${escapeHtml(f.name)}</strong></td>
                              <td class="mono">${escapeHtml(f.phone)}</td>
                              <td>${escapeHtml(f.appointment_count ?? 0)}</td>
                              <td>${escapeHtml(f.created_at || "—")}</td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="5">${renderEmptyState({ title: t("admin.emptyFarmersTitle"), message: t("admin.emptyFarmersMsg") })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
        body.querySelector("#admin-farmer-search").addEventListener("input", (e) => {
          farmerSearch = e.target.value.trim().toLowerCase();
          load();
        });
      } else {
        body.innerHTML = `
          <div class="panel">
            <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("op.dispatchTitle"))}</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t("admin.colId"))}</th><th>${escapeHtml(t("fw.colFarmer"))}</th><th>${escapeHtml(t("op.colRecipient"))}</th><th>${escapeHtml(t("admin.colTracking"))}</th><th>${escapeHtml(t("common.status"))}</th></tr></thead>
                <tbody>
                  ${
                    queue.length
                      ? queue
                          .map(
                            (d) => `<tr>
                              <td class="mono">#${d.dispatch_id}</td>
                              <td>${escapeHtml(d.farmer_name)}</td>
                              <td>${escapeHtml(d.recipient_name)}</td>
                              <td class="mono">${escapeHtml(d.tracking_number || "—")}</td>
                              <td>${statusBadge(d.dispatch_status)}</td>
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
      }
    } catch (err) {
      container.innerHTML = renderAlert(err.message);
    }
  }

  await load();
}
