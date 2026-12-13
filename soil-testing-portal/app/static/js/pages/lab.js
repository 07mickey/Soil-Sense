import { apiRequest } from "../api.js";
import { t } from "../i18n/index.js";
import {
  escapeHtml,
  renderAlert,
  renderEmptyState,
  showToast,
  statusBadge,
} from "../ui.js";

function reportReviewBadge(status) {
  if (!status) return `<span class="badge badge-info">${escapeHtml(t("lab.noReportYet"))}</span>`;
  if (status === "Approved") return statusBadge("Approved");
  if (status === "Rejected") return statusBadge("Rejected");
  return `<span class="badge badge-warning">${escapeHtml(t("lab.pendingReview"))}</span>`;
}

export async function renderLabWorkspace(container, user) {
  let activeFilter = "all";
  let lastIncomingCount = null;
  let pollTimer = null;

  async function load({ silent = false } = {}) {
    if (!silent) {
      container.innerHTML = `<div class="loading-state">${escapeHtml(t("common.loading"))}</div>`;
    }
    try {
      const samplesRes = await apiRequest("/api/lab/samples");
      const samples = samplesRes.samples || [];

      const incomingCount =
        typeof samplesRes.incoming_count === "number"
          ? samplesRes.incoming_count
          : samples.filter((s) => ["Collected", "In_Transit", "InTransit"].includes(s.sample_status)).length;
      const readyToUploadCount = samples.filter(
        (s) => s.sample_status === "Received" && !s.report_id
      ).length;
      const pendingReviewCount = samples.filter(
        (s) => s.report_approval_status === "Pending_Review"
      ).length;
      const rejectedCount = samples.filter(
        (s) => s.report_approval_status === "Rejected"
      ).length;

      if (silent && lastIncomingCount !== null && incomingCount > lastIncomingCount) {
        const diff = incomingCount - lastIncomingCount;
        showToast(t("lab.newSamplesToast", { count: diff }));
      }
      lastIncomingCount = incomingCount;

      const filteredSamples = samples.filter((s) => {
        if (activeFilter === "incoming") {
          return ["Collected", "In_Transit", "InTransit"].includes(s.sample_status);
        }
        if (activeFilter === "received") {
          return s.sample_status === "Received" && s.report_approval_status !== "Approved";
        }
        if (activeFilter === "rejected") {
          return s.report_approval_status === "Rejected";
        }
        if (activeFilter === "approved") {
          return s.report_approval_status === "Approved";
        }
        return true;
      });

      container.innerHTML = `
        <div id="lab-queue-root">
          <header class="workbench-header">
            <div>
              <span class="fj-step-tag" style="color:#8FD3B4;">${escapeHtml(t("lab.title"))}</span>
              <h1>${escapeHtml(t("lab.subtitle"))}</h1>
              <p>${escapeHtml(user.name)} &middot; ${escapeHtml(t("role." + user.role))}</p>
            </div>
            <div class="workbench-metrics">
              <div><span>${escapeHtml(t("lab.incoming"))}</span><strong>${incomingCount}</strong></div>
              <div><span>${escapeHtml(t("lab.needsPdf"))}</span><strong>${readyToUploadCount}</strong></div>
              <div><span>${escapeHtml(t("lab.pendingReview"))}</span><strong>${pendingReviewCount}</strong></div>
              <div><span>${escapeHtml(t("lab.returned"))}</span><strong>${rejectedCount}</strong></div>
            </div>
          </header>

          ${
            incomingCount > 0
              ? `<div class="panel-muted" role="status" style="margin-bottom:1rem;border-left:4px solid var(--forest);display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
                  <div>
                    <strong>${escapeHtml(t("lab.waitingBanner", { count: incomingCount }))}</strong>
                    <div style="font-size:0.86rem;color:var(--ink-muted);">${escapeHtml(t("lab.waitingBannerSub"))}</div>
                  </div>
                  ${
                    activeFilter !== "incoming"
                      ? `<button type="button" id="lab-jump-incoming" class="btn btn-primary btn-sm">${escapeHtml(t("lab.viewIncoming", { count: incomingCount }))}</button>`
                      : ""
                  }
                </div>`
              : ""
          }

          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:1rem;">
            <div class="portal-tabs" style="margin-bottom:0;" role="tablist" aria-label="${escapeHtml(t("lab.title"))}">
              <button class="tab-btn ${activeFilter === "all" ? "active" : ""}" data-filter="all">${escapeHtml(t("common.all"))} (${samples.length})</button>
              <button class="tab-btn ${activeFilter === "incoming" ? "active" : ""}" data-filter="incoming">${escapeHtml(t("lab.incoming"))} (${incomingCount})</button>
              <button class="tab-btn ${activeFilter === "received" ? "active" : ""}" data-filter="received">${escapeHtml(t("lab.readyForPdf"))} (${readyToUploadCount})</button>
              <button class="tab-btn ${activeFilter === "rejected" ? "active" : ""}" data-filter="rejected">${escapeHtml(t("lab.returned"))} (${rejectedCount})</button>
              <button class="tab-btn ${activeFilter === "approved" ? "active" : ""}" data-filter="approved">${escapeHtml(t("lab.approved"))}</button>
            </div>
            <button id="lab-refresh-btn" type="button" class="btn btn-secondary btn-sm">${escapeHtml(t("lab.refreshQueue"))}</button>
          </div>

          <section class="panel" aria-label="${escapeHtml(t("lab.queueAria"))}">
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>${escapeHtml(t("lab.colSample"))}</th>
                    <th>${escapeHtml(t("lab.colFarmerPlot"))}</th>
                    <th>${escapeHtml(t("fw.colSampleStatus"))}</th>
                    <th>${escapeHtml(t("lab.colPdfStatus"))}</th>
                    <th>${escapeHtml(t("common.actions"))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    filteredSamples.length
                      ? filteredSamples
                          .map((s) => {
                            const sid = s.sample_id ?? s.id;
                            const canReceive = ["Collected", "In_Transit", "InTransit"].includes(
                              s.sample_status
                            );
                            const canUpload =
                              !canReceive && s.report_approval_status !== "Approved";
                            return `
                              <tr>
                                <td>
                                  <strong class="mono">${escapeHtml(s.sample_code)}</strong>
                                  <div style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(t("lab.requestPrefix"))} #${escapeHtml(s.appointment_id)}${s.collected_at ? ` &middot; ${escapeHtml(t("lab.collectedPrefix"))} ${escapeHtml(s.collected_at.slice(0, 10))}` : ""}</div>
                                </td>
                                <td>
                                  <strong>${escapeHtml(s.farmer_name || t("role.farmer"))}</strong>
                                  <div style="font-size:0.82rem;color:var(--ink-muted);">${escapeHtml(s.land_details || "—")}</div>
                                </td>
                                <td>${statusBadge(s.sample_status)}</td>
                                <td>
                                  ${reportReviewBadge(s.report_approval_status)}
                                  ${
                                    s.report_filename
                                      ? `<div style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.2rem;">${escapeHtml(s.report_filename)}</div>`
                                      : ""
                                  }
                                  ${
                                    s.report_approval_status === "Rejected" && s.report_rejection_reason
                                      ? `<div style="font-size:0.8rem;color:var(--danger);margin-top:0.2rem;">${escapeHtml(t("lab.reasonPrefix"))}: ${escapeHtml(s.report_rejection_reason)}</div>`
                                      : ""
                                  }
                                </td>
                                <td>
                                  ${
                                    canReceive
                                      ? `<button type="button" class="btn btn-primary btn-sm lab-receive-btn" data-id="${sid}">${escapeHtml(t("lab.markReceived"))}</button>`
                                      : canUpload
                                      ? `<form class="lab-upload-form" data-id="${sid}" style="display:flex;flex-direction:column;gap:0.35rem;max-width:260px;">
                                          <input type="file" name="file" accept="application/pdf,.pdf" required style="font-size:0.8rem;" />
                                          <input type="text" name="notes" class="input" placeholder="${escapeHtml(t("lab.notePlaceholder"))}" style="padding:0.3rem 0.5rem;font-size:0.82rem;" />
                                          <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(s.report_approval_status === "Rejected" ? t("lab.reuploadPdf") : t("lab.uploadPdf"))}</button>
                                        </form>`
                                      : `<span style="font-size:0.84rem;color:var(--forest);">${escapeHtml(t("lab.approvedPublished"))}</span>`
                                  }
                                </td>
                              </tr>
                            `;
                          })
                          .join("")
                      : `<tr><td colspan="5">${renderEmptyState({
                          title: t("lab.emptyTitle"),
                          message: t("lab.emptyMsg"),
                        })}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </section>
        </div>
      `;

      container.querySelectorAll("[data-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeFilter = btn.dataset.filter;
          load();
        });
      });

      container.querySelector("#lab-jump-incoming")?.addEventListener("click", () => {
        activeFilter = "incoming";
        load();
      });

      container.querySelector("#lab-refresh-btn")?.addEventListener("click", () => load());

      container.querySelectorAll(".lab-receive-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await apiRequest(`/api/lab/samples/${btn.dataset.id}/receive`, {
              method: "POST",
              body: JSON.stringify({}),
            });
            showToast(t("lab.receivedToast"));
            load();
          } catch (err) {
            showToast(err.message, "error");
            btn.disabled = false;
          }
        });
      });

      container.querySelectorAll(".lab-upload-form").forEach((form) => {
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const fileInput = form.querySelector('input[type="file"]');
          const notesInput = form.querySelector('input[name="notes"]');
          const file = fileInput?.files?.[0];
          if (!file) return;
          if (!file.name.toLowerCase().endsWith(".pdf")) {
            showToast(t("pdf.onlyPdf"), "error");
            return;
          }
          const fd = new FormData();
          fd.append("file", file);
          if (notesInput?.value.trim()) {
            fd.append("notes", notesInput.value.trim());
          }
          const submitBtn = form.querySelector('button[type="submit"]');
          if (submitBtn) submitBtn.disabled = true;
          try {
            await apiRequest(`/api/lab/samples/${form.dataset.id}/report`, {
              method: "POST",
              body: fd,
            });
            showToast(t("lab.uploadedToast"));
            load();
          } catch (err) {
            showToast(err.message, "error");
            if (submitBtn) submitBtn.disabled = false;
          }
        });
      });
    } catch (err) {
      if (!silent) {
        container.innerHTML = renderAlert(err.message);
      }
    }
  }

  await load();

  pollTimer = window.setInterval(() => {
    const root = container.querySelector("#lab-queue-root");
    if (!root || !document.body.contains(root)) {
      window.clearInterval(pollTimer);
      return;
    }
    const activeInput = container.querySelector('input[type="file"]');
    if (activeInput?.files?.length) return;
    load({ silent: true });
  }, 20000);
}
