import { apiRequest } from "../api.js";
import { renderLanguageSelector, t } from "../i18n/index.js";
import {
  animateCircularProgress,
  animateJourneyBeam,
  animateListItems,
} from "../motion.js";
import {
  confirmAction,
  escapeHtml,
  renderAlert,
  renderAnimatedList,
  renderCircularProgress,
  renderEmptyState,
  renderLinearProgress,
  renderSkeleton,
  renderStepProgress,
  showToast,
  statusBadge,
} from "../ui.js";

function farmerSubnav(pathname) {
  const items = [
    { href: "/farmer", label: t("farmer.nav.dashboard") },
    { href: "/farmer/farms", label: t("farmer.nav.farms") },
    { href: "/farmer/ledger", label: t("farmer.nav.ledger") },
    { href: "/farmer/requests/new", label: t("farmer.nav.newRequest") },
    { href: "/farmer/requests", label: t("farmer.nav.requests") },
    { href: "/farmer/reports", label: t("farmer.nav.reports") },
    { href: "/farmer/advisory", label: t("farmer.nav.advisory") },
    { href: "/farmer/profile", label: t("farmer.nav.profile") },
  ];
  return `
    <nav class="portal-tabs" aria-label="${escapeHtml(t("farmer.navLabel"))}">
      ${items
        .map((i) => {
          const active =
            i.href === "/farmer"
              ? pathname === "/farmer"
              : i.href === "/farmer/requests"
              ? pathname === "/farmer/requests" || /^\/farmer\/requests\/\d+/.test(pathname)
              : pathname.startsWith(i.href);
          return `<a href="${i.href}" data-link class="tab-btn ${active ? "active" : ""}">${escapeHtml(i.label)}</a>`;
        })
        .join("")}
    </nav>
  `;
}

// 1. Farmer Dashboard (/farmer)
export async function renderFarmerDashboard(container, user, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">${escapeHtml(t("farmer.loadingDashboard"))}</div>`;
  try {
    const [apptsRes, plotsRes, reportsRes, cropsRes] = await Promise.all([
      apiRequest("/api/appointments"),
      apiRequest("/api/farm/plots"),
      apiRequest("/api/farmer/reports"),
      apiRequest("/api/farm/crops").catch(() => ({ crops: [] })),
    ]);

    const appointments = apptsRes.appointments || [];
    const plots = plotsRes.plots || [];
    const reports = reportsRes.reports || [];
    const crops = cropsRes.crops || [];

    const reportByApptId = {};
    reports.forEach((r) => {
      reportByApptId[r.appointment_id] = r;
    });

    const latestCropByPlot = {};
    crops.forEach((c) => {
      if (!latestCropByPlot[c.plot_id]) latestCropByPlot[c.plot_id] = c;
    });

    const pendingAppts = appointments.filter((a) => a.status === "Pending");
    const upcomingAppts = appointments.filter((a) => a.status === "Approved");
    const completedCount = appointments.filter((a) => a.status === "Completed").length;
    const totalArea = plots.reduce((sum, p) => sum + (Number(p.area) || 0), 0);

    const statusLine = [
      pendingAppts.length ? t("farmer.dashPendingCount", { count: pendingAppts.length }) : null,
      upcomingAppts.length ? t("farmer.dashScheduledCount", { count: upcomingAppts.length }) : null,
      reports.length ? t("farmer.dashReportCount", { count: reports.length }) : null,
    ]
      .filter(Boolean)
      .join(" · ");

    container.innerHTML = `
      ${farmerSubnav(pathname)}

      <!-- 1 & 2. Personalized Welcome & Agricultural Landscape Hero -->
      <section class="dash-hero" data-hero-anim>
        <div class="dash-hero-copy">
          <span class="fj-step-tag">${escapeHtml(user.name)} &middot; ${escapeHtml(t("farmer.dashWorkspaceTag"))}</span>
          <h1>${escapeHtml(t("farmer.dashTitle"))}</h1>
          <p class="page-subtitle">
            ${escapeHtml(statusLine || t("farmer.dashSubtitleDefault"))}
          </p>
          <nav class="dash-quick-actions" aria-label="${escapeHtml(t("farmer.dashQuickActions"))}">
            <a href="/farmer/farms" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.nav.farms"))}</a>
            <a href="/farmer/requests/new" data-link class="btn btn-primary btn-sm">${escapeHtml(t("farmer.nav.newRequest"))}</a>
            <a href="/farmer/requests" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.nav.requests"))}</a>
            <a href="/farmer/reports" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.nav.reports"))}</a>
            <a href="/farmer/ledger" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.nav.ledger"))}</a>
            <a href="/farmer/advisory" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.nav.advisory"))}</a>
          </nav>
        </div>
        <div class="dash-hero-media">
          <img src="/static/images/hero-field.jpg" alt="Cultivated agricultural field rows in morning light" />
          <div class="dash-hero-caption">
            <span>${escapeHtml(t("farmer.dashPlotsMeta", { count: plots.length, area: totalArea ? totalArea.toFixed(1) : "0" }))}</span>
            <span>${escapeHtml(t("farmer.dashReportsMeta", { count: reports.length }))}</span>
          </div>
        </div>
      </section>

      <!-- 3. Farm Overview & Plot Highlights -->
      <section class="dash-section" aria-label="${escapeHtml(t("farmer.dashOverviewTitle"))}">
        <div class="card-header" style="margin-bottom:0.85rem;">
          <div>
            <h2>${escapeHtml(t("farmer.dashOverviewTitle"))}</h2>
            <p class="page-subtitle" style="margin-top:0.15rem;">${escapeHtml(t("farmer.dashOverviewSub"))}</p>
          </div>
          <a href="/farmer/farms" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.dashExploreFarms", { count: plots.length }))}</a>
        </div>
        ${
          plots.length
            ? `<div class="dash-plot-highlights">
                ${plots
                  .slice(0, 3)
                  .map((p, idx) => {
                    const crop = latestCropByPlot[p.id];
                    const plotAppts = getPlotAppointments(p, appointments);
                    const testState = getPlotTestingSummary(plotAppts, reportByApptId);
                    return `
                      <a href="/farmer/farms/${p.id}" data-link class="dash-plot-tile">
                        <div class="dash-plot-thumb">
                          ${renderPlotParcelSvg(p, idx)}
                          <span class="plot-survey-tag mono">#${escapeHtml(p.survey_number || "—")}</span>
                        </div>
                        <div class="dash-plot-info">
                          <div class="plot-card-head">
                            <strong>${escapeHtml(p.plot_name)}</strong>
                            ${
                              testState.status === "NOT_TESTED"
                                ? `<span class="badge badge-info">${escapeHtml(t("farmer.dashNotTested"))}</span>`
                                : statusBadge(testState.status)
                            }
                          </div>
                          <div class="dash-plot-sub">
                            ${escapeHtml(p.area)} ${escapeHtml(p.area_unit || "Acres")}
                            ${p.soil_type ? ` &middot; ${escapeHtml(p.soil_type)}` : ""}
                            ${crop ? ` &middot; ${escapeHtml(crop.crop_name)}` : ""}
                          </div>
                        </div>
                      </a>
                    `;
                  })
                  .join("")}
              </div>`
            : renderEmptyState({
                title: "No farm plots registered yet",
                message: "Register your farm plots with survey numbers and acreage to connect soil tests directly to each parcel.",
                actionHtml: `<a href="/farmer/farms/new" data-link class="btn btn-primary btn-sm">Add Your First Plot</a>`,
              })
        }
      </section>

      <!-- 4–8. Asymmetrical Journal Split: Soil Testing, Upcoming Collections, Reports & Recent Farming Activity -->
      <div class="dash-journal-grid">
        <div class="form-stack">
          <section class="panel" aria-label="Soil Testing Overview">
            <div class="card-header">
              <h2>Soil Testing Overview</h2>
              <a href="/farmer/requests" data-link>All Requests (${appointments.length})</a>
            </div>
            <div class="ledger-counts" style="padding-bottom:0.85rem;margin-bottom:0.85rem;border-bottom:1px solid var(--border-subtle);">
              <span>Total <strong>${appointments.length}</strong></span>
              <span>Pending <strong>${pendingAppts.length}</strong></span>
              <span>Approved <strong>${upcomingAppts.length}</strong></span>
              <span>Completed <strong>${completedCount}</strong></span>
            </div>

            ${
              upcomingAppts.length
                ? `<div class="dash-upcoming-box">
                    <span class="tracking-kicker">Upcoming Collection Activities</span>
                    ${upcomingAppts
                      .slice(0, 2)
                      .map(
                        (a) => `<div class="list-row">
                          <div>
                            <a href="/farmer/requests/${a.id}" data-link><strong>Request #${a.id}</strong></a>
                            <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(a.land_details)} &middot; ${escapeHtml(a.preferred_date)} (${escapeHtml(a.preferred_time || "")})</div>
                          </div>
                          <a href="/farmer/requests/${a.id}" data-link class="btn btn-secondary btn-sm">Track</a>
                        </div>`
                      )
                      .join("")}
                  </div>`
                : ""
            }

            <h3 style="font-size:0.96rem;margin:0.85rem 0 0.45rem;">Pending &amp; Recent Requests</h3>
            ${
              appointments.length
                ? appointments
                    .slice(0, 5)
                    .map((a) => {
                      const hasRep = Boolean(reportByApptId[a.id]);
                      return `<div class="list-row">
                        <div>
                          <a href="/farmer/requests/${a.id}" data-link><strong>Request #${a.id}</strong></a>
                          <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(a.land_details)} &middot; Preferred: ${escapeHtml(a.preferred_date)}</div>
                        </div>
                        <div class="action-row">
                          ${statusBadge(hasRep ? "READY" : a.status)}
                          <a href="/farmer/requests/${a.id}" data-link class="btn btn-secondary btn-sm">Details</a>
                        </div>
                      </div>`;
                    })
                    .join("")
                : renderEmptyState({
                    title: "No soil-testing requests yet",
                    message: "Choose a preferred collection date and time slot to start soil testing.",
                    actionHtml: `<a href="/farmer/requests/new" data-link class="btn btn-primary btn-sm">Request Soil Test</a>`,
                  })
            }
          </section>
        </div>

        <div class="form-stack">
          <section class="panel" aria-label="Published Soil Reports">
            <div class="card-header">
              <h2>Published Soil Reports</h2>
              <a href="/farmer/reports" data-link>Open Library (${reports.length})</a>
            </div>
            ${
              reports.length
                ? reports
                    .slice(0, 4)
                    .map(
                      (r) => `<div class="list-row">
                        <div>
                          <strong>Request #${r.appointment_id} Report</strong>
                          <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(r.original_filename || "soil-report.pdf")} &middot; ${escapeHtml((r.uploaded_at || "").slice(0, 10))}</div>
                        </div>
                        <div class="action-row">
                          <a href="/farmer/reports/${r.appointment_id}" data-link class="btn btn-secondary btn-sm">View PDF</a>
                          <a href="/api/appointments/${r.appointment_id}/report/download" class="btn btn-primary btn-sm" target="_blank" rel="noopener">Download</a>
                        </div>
                      </div>`
                    )
                    .join("")
                : renderEmptyState({
                    title: "No published reports yet",
                    message: "Reports appear here once laboratory analysis is authorized and the PDF is uploaded.",
                  })
            }
          </section>

          <section class="panel" aria-label="Recent Farming Activity">
            <div class="card-header">
              <h2>Recent Crop &amp; Farm Activity</h2>
              <a href="/farmer/farms" data-link>My Farms</a>
            </div>
            ${
              crops.length
                ? crops
                    .slice(0, 4)
                    .map(
                      (c) => `<div class="list-row">
                        <div>
                          <strong>${escapeHtml(c.crop_name)}</strong> ${c.plot_name ? `&middot; <a href="/farmer/farms/${c.plot_id}" data-link>${escapeHtml(c.plot_name)}</a>` : ""}
                          <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(c.season || "")} ${escapeHtml(c.year || "")}${c.actual_harvested_quantity ? ` &middot; ${escapeHtml(c.actual_harvested_quantity)} ${escapeHtml(c.quantity_unit || "")}` : ""}</div>
                        </div>
                        <span class="badge badge-info">${escapeHtml(c.season || "Crop")}</span>
                      </div>`
                    )
                    .join("")
                : renderEmptyState({
                    title: "No recent crop records",
                    message: "Cultivation records linked to your farm plots will appear here.",
                  })
            }
          </section>
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

function renderPlotParcelSvg(plot, index = 0) {
  const soil = String(plot.soil_type || "").toLowerCase();
  const palette = soil.includes("black") || soil.includes("clay")
    ? { bg: "#ECEAE2", fill: "#C8C1AE", stroke: "#244C3B", accent: "#557F9B" }
    : soil.includes("red") || soil.includes("loam")
    ? { bg: "#F4EDE3", fill: "#DFC3AC", stroke: "#244C3B", accent: "#A66B45" }
    : { bg: "#EAF0EA", fill: "#C9DACB", stroke: "#244C3B", accent: "#D8A943" };

  const variant = Number(plot.id || index) % 3;
  const polygonPoints =
    variant === 0
      ? "44,24 196,18 228,84 176,104 34,92"
      : variant === 1
      ? "32,32 184,18 230,58 204,102 52,96"
      : "54,20 218,28 226,90 144,104 34,76";

  return `
    <svg class="plot-parcel-svg" viewBox="0 0 260 120" aria-hidden="true">
      <rect width="260" height="120" fill="${palette.bg}" />
      <path d="M0 28 Q75 18 140 30 T260 24" fill="none" stroke="${palette.stroke}" stroke-opacity="0.14" stroke-width="1.2" />
      <path d="M0 58 Q90 48 155 64 T260 54" fill="none" stroke="${palette.stroke}" stroke-opacity="0.14" stroke-width="1.2" />
      <path d="M0 90 Q70 78 145 94 T260 86" fill="none" stroke="${palette.stroke}" stroke-opacity="0.14" stroke-width="1.2" />
      <polygon points="${polygonPoints}" fill="${palette.fill}" fill-opacity="0.58" stroke="${palette.stroke}" stroke-width="2" stroke-linejoin="round" />
      <circle cx="130" cy="62" r="4" fill="${palette.accent}" stroke="#FFFFFF" stroke-width="1.5" />
      <g transform="translate(232,16)" stroke="${palette.stroke}" stroke-opacity="0.55" stroke-width="1.3">
        <line x1="0" y1="10" x2="0" y2="-4" />
        <polyline points="-3,0 0,-4 3,0" fill="none" />
      </g>
    </svg>
  `;
}

function getPlotAppointments(plot, appointments) {
  const pid = Number(plot.id);
  const nameLower = String(plot.plot_name || "").trim().toLowerCase();
  const surveyLower = String(plot.survey_number || "").trim().toLowerCase();
  return appointments.filter((a) => {
    if (a.plot_id != null && Number(a.plot_id) === pid) return true;
    const ld = String(a.land_details || "").toLowerCase();
    return (surveyLower && ld.includes(surveyLower)) || (nameLower && ld.includes(nameLower));
  });
}

function getPlotTestingSummary(plotAppts, reportByApptId) {
  if (!plotAppts.length) {
    return { lastDate: "Not tested yet", status: "NOT_TESTED", label: "Not Tested Yet" };
  }
  const latest = plotAppts[0];
  const hasReport = plotAppts.some((a) => Boolean(reportByApptId[a.id]));
  return {
    lastDate: latest.preferred_date || (latest.created_at || "").slice(0, 10) || "Recorded",
    status: hasReport ? "READY" : latest.status,
    label: hasReport ? "Report Available" : latest.status,
  };
}

// 2. My Farms (/farmer/farms)
export async function renderFarmerFarms(container, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading your farms &amp; plot registry...</div>`;
  try {
    const [plotsRes, cropsRes, apptsRes, reportsRes] = await Promise.all([
      apiRequest("/api/farm/plots"),
      apiRequest("/api/farm/crops").catch(() => ({ crops: [] })),
      apiRequest("/api/appointments").catch(() => ({ appointments: [] })),
      apiRequest("/api/farmer/reports").catch(() => ({ reports: [] })),
    ]);

    const plots = plotsRes.plots || [];
    const crops = cropsRes.crops || [];
    const appointments = apptsRes.appointments || [];
    const reports = reportsRes.reports || [];

    const reportByApptId = {};
    reports.forEach((r) => {
      reportByApptId[r.appointment_id] = r;
    });

    const latestCropByPlot = {};
    crops.forEach((c) => {
      if (!latestCropByPlot[c.plot_id]) latestCropByPlot[c.plot_id] = c;
    });

    const totalArea = plots.reduce((sum, p) => sum + (Number(p.area) || 0), 0);
    let search = "";

    const renderGrid = () => {
      const filtered = plots.filter((p) => {
        if (!search) return true;
        const hay = `${p.plot_name} ${p.survey_number} ${p.soil_type || ""} ${p.taluk || ""} ${p.district || ""}`.toLowerCase();
        return hay.includes(search);
      });

      const gridEl = container.querySelector("#farms-grid-body");
      if (!gridEl) return;

      gridEl.innerHTML = filtered.length
        ? `<div class="plot-journal-grid">
            ${filtered
              .map((p, idx) => {
                const crop = latestCropByPlot[p.id];
                const plotAppts = getPlotAppointments(p, appointments);
                const testState = getPlotTestingSummary(plotAppts, reportByApptId);
                const cropText = crop
                  ? `${crop.crop_name}${crop.season ? ` (${crop.season} ${crop.year || ""})` : ""}`
                  : "No crop recorded";
                const locText = [p.taluk, p.district].filter(Boolean).join(", ");
                return `
                  <article class="plot-journal-card">
                    <a href="/farmer/farms/${p.id}" data-link class="plot-parcel-link" aria-label="View details for ${escapeHtml(p.plot_name)}">
                      ${renderPlotParcelSvg(p, idx)}
                      <span class="plot-survey-tag mono">Survey #${escapeHtml(p.survey_number || "—")}</span>
                    </a>
                    <div class="plot-card-body">
                      <div class="plot-card-head">
                        <div>
                          <h2><a href="/farmer/farms/${p.id}" data-link>${escapeHtml(p.plot_name)}</a></h2>
                          ${locText ? `<div class="plot-loc">${escapeHtml(locText)}</div>` : ""}
                        </div>
                        ${
                          testState.status === "NOT_TESTED"
                            ? `<span class="badge badge-info">Not Tested Yet</span>`
                            : statusBadge(testState.status)
                        }
                      </div>

                      <dl class="plot-meta-grid">
                        <div>
                          <dt>Land Area</dt>
                          <dd>${escapeHtml(p.area)} ${escapeHtml(p.area_unit || "Acres")}</dd>
                        </div>
                        <div>
                          <dt>Soil Type</dt>
                          <dd>${escapeHtml(p.soil_type || "Not recorded")}</dd>
                        </div>
                        <div>
                          <dt>Crop Info</dt>
                          <dd>${escapeHtml(cropText)}</dd>
                        </div>
                        <div>
                          <dt>Last Soil Test</dt>
                          <dd class="mono">${escapeHtml(testState.lastDate)}</dd>
                        </div>
                      </dl>

                      <div class="plot-card-actions">
                        <a href="/farmer/farms/${p.id}" data-link class="btn btn-primary btn-sm">Explore Plot</a>
                        <a href="/farmer/requests/new?plot_id=${p.id}" data-link class="btn btn-secondary btn-sm">Request Soil Test</a>
                        <a href="/farmer/farms/${p.id}/edit" data-link class="btn btn-secondary btn-sm">Edit</a>
                        <button class="btn btn-danger btn-sm del-plot" data-id="${p.id}" type="button">Delete</button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </div>`
        : renderEmptyState({
            title: plots.length ? "No matching farm plots" : "No farm plots registered yet",
            message: plots.length
              ? "Try adjusting your search query."
              : "Add your first farm plot to start recording crops and harvests.",
            actionHtml: `<a href="/farmer/farms/new" data-link class="btn btn-primary btn-sm">Add Farm Plot</a>`,
          });

      gridEl.querySelectorAll(".del-plot").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const { confirmed } = await confirmAction({
            title: "Delete Farm Plot",
            message: "Are you sure you want to delete this farm plot? Existing appointment history is preserved.",
            confirmLabel: "Delete Plot",
            danger: true,
          });
          if (!confirmed) return;
          try {
            await apiRequest(`/api/farm/plots/${btn.dataset.id}`, { method: "DELETE" });
            showToast("Farm plot deleted.");
            renderFarmerFarms(container, pathname);
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    };

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <section class="farms-hero">
        <div class="farms-hero-copy">
          <span class="fj-step-tag">Living Soil Journal &middot; Land Registry</span>
          <h1>My Farms &amp; Registered Plots</h1>
          <p class="page-subtitle">Explore each agricultural parcel, view recorded crops and soil testing history, or request a new soil test directly from a plot.</p>
          <div class="farms-hero-stats">
            <div><span>Registered Plots</span><strong>${plots.length}</strong></div>
            <div><span>Total Recorded Area</span><strong>${totalArea ? `${totalArea.toFixed(1)} Acres` : "0 Acres"}</strong></div>
            <div><span>Crop Records</span><strong>${crops.length}</strong></div>
          </div>
          <div class="action-row" style="margin-top:1rem;">
            <a href="/farmer/farms/new" data-link class="btn btn-primary">Add Farm Plot</a>
          </div>
        </div>
        <div class="farms-hero-media">
          <img src="/static/images/farmland-rows.jpg" alt="Lush green crop rows across rich red-brown Indian farmland" />
          <div class="farms-hero-caption">REGISTERED PARCELS &middot; SURVEY LEDGER</div>
        </div>
      </section>

      ${
        plots.length > 1
          ? `<div class="filter-bar" style="margin-bottom:1.15rem;">
              <input id="farms-search" class="input" type="search" placeholder="Search by plot name, survey number, soil type, or district..." />
            </div>`
          : ""
      }

      <div id="farms-grid-body"></div>
    `;

    renderGrid();
    container.querySelector("#farms-search")?.addEventListener("input", (e) => {
      search = e.target.value.trim().toLowerCase();
      renderGrid();
    });
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 2b. Plot Details (/farmer/farms/:id)
export async function renderFarmerPlotDetail(container, { plotId, pathname }) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading plot field journal...</div>`;
  try {
    const [plotsRes, cropsRes, apptsRes, reportsRes] = await Promise.all([
      apiRequest("/api/farm/plots"),
      apiRequest(`/api/farm/crops?plot_id=${encodeURIComponent(plotId)}`).catch(() => ({ crops: [] })),
      apiRequest("/api/appointments").catch(() => ({ appointments: [] })),
      apiRequest("/api/farmer/reports").catch(() => ({ reports: [] })),
    ]);

    const plot = (plotsRes.plots || []).find((p) => String(p.id) === String(plotId));
    if (!plot) {
      container.innerHTML = `
        ${farmerSubnav(pathname)}
        ${renderEmptyState({
          title: "Farm plot not found",
          message: "This plot does not exist or belongs to another account.",
          actionHtml: `<a href="/farmer/farms" data-link class="btn btn-primary btn-sm">Back to My Farms</a>`,
        })}
      `;
      return;
    }

    const crops = cropsRes.crops || [];
    const appointments = apptsRes.appointments || [];
    const reports = reportsRes.reports || [];
    const reportByApptId = {};
    reports.forEach((r) => {
      reportByApptId[r.appointment_id] = r;
    });

    const plotAppts = getPlotAppointments(plot, appointments);
    const plotReports = plotAppts.map((a) => reportByApptId[a.id]).filter(Boolean);
    const testState = getPlotTestingSummary(plotAppts, reportByApptId);
    const locParts = [plot.landmark, plot.taluk, plot.district].filter(Boolean);

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header" style="margin-bottom:1rem;">
        <div>
          <a href="/farmer/farms" data-link class="mono" style="font-size:0.82rem;color:var(--forest);">&larr; Back to My Farms</a>
        </div>
        <div class="action-row">
          <a href="/farmer/farms/${plot.id}/edit" data-link class="btn btn-secondary btn-sm">Edit Plot</a>
          <a href="/farmer/requests/new?plot_id=${plot.id}" data-link class="btn btn-primary btn-sm">Request Soil Test</a>
        </div>
      </div>

      <section class="panel plot-detail-hero">
        <div class="plot-detail-parcel">
          ${renderPlotParcelSvg(plot, 0)}
        </div>
        <div class="plot-detail-summary">
          <div class="tracking-section-head">
            <span class="fj-step-tag">Plot Field Journal &middot; Survey #${escapeHtml(plot.survey_number || "—")}</span>
            ${
              testState.status === "NOT_TESTED"
                ? `<span class="badge badge-info">Not Tested Yet</span>`
                : statusBadge(testState.status)
            }
          </div>
          <h1 style="margin:0.3rem 0 0.35rem;">${escapeHtml(plot.plot_name)}</h1>
          <p class="page-subtitle" style="margin-top:0;">
            ${escapeHtml(plot.area)} ${escapeHtml(plot.area_unit || "Acres")}
            ${plot.soil_type ? ` &middot; ${escapeHtml(plot.soil_type)}` : ""}
            ${locParts.length ? ` &middot; ${escapeHtml(locParts.join(", "))}` : ""}
          </p>
          <div class="plot-detail-kpis">
            <div><span>Latest Crop</span><strong>${escapeHtml(crops[0]?.crop_name || "Not recorded")}</strong></div>
            <div><span>Last Soil Test</span><strong class="mono">${escapeHtml(testState.lastDate)}</strong></div>
            <div><span>Requests Linked</span><strong>${plotAppts.length}</strong></div>
            <div><span>Published Reports</span><strong>${plotReports.length}</strong></div>
          </div>
        </div>
      </section>

      <div class="plot-detail-grid">
        <div class="form-stack">
          <section class="panel" aria-label="Land Information">
            <h2 style="margin-bottom:0.85rem;">Land Information</h2>
            <dl class="plot-meta-grid">
              <div><dt>Plot Name</dt><dd>${escapeHtml(plot.plot_name)}</dd></div>
              <div><dt>Survey Number</dt><dd class="mono">${escapeHtml(plot.survey_number || "—")}</dd></div>
              <div><dt>Land Area</dt><dd>${escapeHtml(plot.area)} ${escapeHtml(plot.area_unit || "Acres")}</dd></div>
              <div><dt>Soil Type</dt><dd>${escapeHtml(plot.soil_type || "Not recorded")}</dd></div>
              <div><dt>Irrigation Source</dt><dd>${escapeHtml(plot.irrigation_source || "Not recorded")}</dd></div>
              <div><dt>Taluk &amp; District</dt><dd>${escapeHtml([plot.taluk, plot.district].filter(Boolean).join(", ") || "Not recorded")}</dd></div>
              <div><dt>Landmark</dt><dd>${escapeHtml(plot.landmark || "Not recorded")}</dd></div>
              <div><dt>Registered On</dt><dd class="mono">${escapeHtml((plot.created_at || "—").slice(0, 10))}</dd></div>
            </dl>
          </section>

          <section class="panel" aria-label="Crop Details">
            <h2 style="margin-bottom:0.85rem;">Crop Details &amp; Cultivation Log</h2>
            ${
              crops.length
                ? crops
                    .map(
                      (c) => `<div class="list-row">
                        <div>
                          <strong>${escapeHtml(c.crop_name)}</strong> ${c.variety ? `<span style="color:var(--ink-muted);">(${escapeHtml(c.variety)})</span>` : ""}
                          <div style="font-size:0.84rem;color:var(--ink-muted);">
                            ${escapeHtml(c.season || "")} ${escapeHtml(c.year || "")}
                            ${c.actual_harvested_quantity ? ` &middot; Harvested: ${escapeHtml(c.actual_harvested_quantity)} ${escapeHtml(c.quantity_unit || "")}` : ""}
                          </div>
                          ${c.notes ? `<div style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.15rem;">${escapeHtml(c.notes)}</div>` : ""}
                        </div>
                        <span class="badge badge-info">${escapeHtml(c.season || "Season")}</span>
                      </div>`
                    )
                    .join("")
                : renderEmptyState({
                    title: "No crop records logged yet",
                    message: "Recorded seasonal crops and harvest details for this plot will appear here.",
                  })
            }
          </section>
        </div>

        <div class="form-stack">
          <section class="panel" aria-label="Soil Testing History">
            <div class="card-header">
              <h2>Soil Testing History</h2>
              <a href="/farmer/requests/new?plot_id=${plot.id}" data-link class="btn btn-primary btn-sm">New Test</a>
            </div>
            ${
              plotAppts.length
                ? plotAppts
                    .map(
                      (a) => `<div class="list-row">
                        <div>
                          <a href="/farmer/requests/${a.id}" data-link><strong>Request #${a.id}</strong></a>
                          <div style="font-size:0.84rem;color:var(--ink-muted);">
                            Preferred: ${escapeHtml(a.preferred_date)} (${escapeHtml(a.preferred_time || "")})
                          </div>
                        </div>
                        <div class="action-row">
                          ${statusBadge(reportByApptId[a.id] ? "READY" : a.status)}
                          <a href="/farmer/requests/${a.id}" data-link class="btn btn-secondary btn-sm">Track</a>
                        </div>
                      </div>`
                    )
                    .join("")
                : renderEmptyState({
                    title: "No soil tests requested for this plot yet",
                    message: "Submit a soil-testing request to schedule collection on this parcel.",
                    actionHtml: `<a href="/farmer/requests/new?plot_id=${plot.id}" data-link class="btn btn-primary btn-sm">Request Soil Test</a>`,
                  })
            }
          </section>

          <section class="panel" aria-label="Related Soil Reports">
            <h2 style="margin-bottom:0.85rem;">Published Soil Reports</h2>
            ${
              plotReports.length
                ? plotReports
                    .map(
                      (r) => `<div class="list-row">
                        <div>
                          <strong>Report for Request #${r.appointment_id}</strong>
                          <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(r.original_filename || "soil-report.pdf")} &middot; ${escapeHtml((r.uploaded_at || "").slice(0, 10))}</div>
                        </div>
                        <div class="action-row">
                          <a href="/farmer/reports/${r.appointment_id}" data-link class="btn btn-secondary btn-sm">View PDF</a>
                          <a href="/api/appointments/${r.appointment_id}/report/download" class="btn btn-primary btn-sm" target="_blank" rel="noopener">Download</a>
                        </div>
                      </div>`
                    )
                    .join("")
                : renderEmptyState({
                    title: "No published soil reports yet",
                    message: "Published PDF reports linked to this plot will appear here after laboratory authorization.",
                  })
            }
          </section>
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 3. Add/Edit Farm (/farmer/farms/new & /farmer/farms/:id/edit)
export async function renderFarmerFarmForm(container, { plotId, navigate, pathname }) {
  const isEdit = Boolean(plotId);
  const soilOptions = [
    "Not Sure",
    "Red Sandy Loam",
    "Black Cotton Soil",
    "Red Clay Loam",
    "Laterite Soil",
    "Alluvial Soil",
    "Sandy Soil",
    "Loamy Soil",
    "Other",
  ];
  let plot = {
    plot_name: "",
    survey_number: "",
    hissa_number: "",
    area: "",
    area_unit: "Acres",
    address_line1: "",
    landmark: "",
    village: "",
    hobli: "",
    taluk: "",
    district: "",
    state: "Karnataka",
    pincode: "",
    soil_type: "Not Sure",
    gps_latitude: "",
    gps_longitude: "",
  };

  if (isEdit) {
    container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading plot details...</div>`;
    try {
      const res = await apiRequest("/api/farm/plots");
      const found = (res.plots || []).find((p) => String(p.id) === String(plotId));
      if (!found) {
        container.innerHTML = `${farmerSubnav(pathname)}${renderAlert("Farm plot not found.")}`;
        return;
      }
      plot = found;
    } catch (err) {
      container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
      return;
    }
  }

  const currentSoil = plot.soil_type || "Not Sure";
  const soilSelectOptions = soilOptions.includes(currentSoil)
    ? soilOptions
    : [...soilOptions, currentSoil];

  container.innerHTML = `
    ${farmerSubnav(pathname)}
    <div class="page-header">
      <div>
        <h1>${escapeHtml(isEdit ? t("farm.editTitle") : t("farm.addTitle"))}</h1>
        <p class="page-subtitle">${escapeHtml(t("farm.formSubtitle"))}</p>
      </div>
      <a href="/farmer/farms" data-link class="btn btn-secondary">${escapeHtml(t("farm.backToFarms"))}</a>
    </div>
    <div id="farm-err"></div>
    <form id="farm-form" class="panel form-stack" novalidate>
      <fieldset style="border:none;padding:0;margin:0;">
        <legend style="font-weight:600;font-size:1.05rem;margin-bottom:0.75rem;color:var(--ink);">${escapeHtml(t("farm.section1"))}</legend>
        <div class="form-grid-2">
          <div class="field">
            <label for="f-name">${escapeHtml(t("farm.plotName"))} *</label>
            <input id="f-name" class="input" required placeholder="e.g. North Paddy Plot" value="${escapeHtml(plot.plot_name || "")}" />
          </div>
          <div class="field">
            <label for="f-area">${escapeHtml(t("farm.areaAcres"))} *</label>
            <input id="f-area" class="input" type="number" step="0.01" min="0.01" required placeholder="e.g. 2.5" value="${escapeHtml(plot.area ?? "")}" />
          </div>
          <div class="field">
            <label for="f-survey">${escapeHtml(t("farm.surveyNumber"))} *</label>
            <input id="f-survey" class="input" required placeholder="e.g. 142" value="${escapeHtml(plot.survey_number || "")}" />
          </div>
          <div class="field">
            <label for="f-hissa">${escapeHtml(t("farm.hissaOptional"))}</label>
            <input id="f-hissa" class="input" placeholder="e.g. 2A or 1/3" value="${escapeHtml(plot.hissa_number || "")}" />
          </div>
        </div>
      </fieldset>

      <fieldset style="border:none;border-top:1px solid var(--border-subtle);padding:1rem 0 0;margin:0;">
        <legend style="font-weight:600;font-size:1.05rem;margin-bottom:0.25rem;color:var(--ink);">${escapeHtml(t("farm.section2"))}</legend>
        <p style="font-size:0.84rem;color:var(--ink-muted);margin:0 0 0.75rem;">${escapeHtml(t("farm.addrHelp"))}</p>
        <div class="form-grid-2">
          <div class="field" style="grid-column:1/-1;">
            <label for="f-addr1">${escapeHtml(t("farm.addrLine1"))} *</label>
            <input id="f-addr1" class="input" required placeholder="e.g. Plot beside Mandya-Koppa main road, East block" value="${escapeHtml(plot.address_line1 || "")}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="f-landmark">${escapeHtml(t("farm.landmark"))}</label>
            <input id="f-landmark" class="input" placeholder="e.g. Near primary school or canal bridge" value="${escapeHtml(plot.landmark || "")}" />
          </div>
          <div class="field">
            <label for="f-village">${escapeHtml(t("farm.village"))} *</label>
            <input id="f-village" class="input" required placeholder="e.g. Doddarasinakere" value="${escapeHtml(plot.village || "")}" />
          </div>
          <div class="field">
            <label for="f-hobli">${escapeHtml(t("farm.hobli"))} *</label>
            <input id="f-hobli" class="input" required placeholder="e.g. Koppa" value="${escapeHtml(plot.hobli || "")}" />
          </div>
          <div class="field">
            <label for="f-taluk">${escapeHtml(t("farm.taluk"))} *</label>
            <input id="f-taluk" class="input" required placeholder="e.g. Maddur" value="${escapeHtml(plot.taluk || "")}" />
          </div>
          <div class="field">
            <label for="f-district">${escapeHtml(t("farm.district"))} *</label>
            <input id="f-district" class="input" required placeholder="e.g. Mandya" value="${escapeHtml(plot.district || "")}" />
          </div>
          <div class="field">
            <label for="f-state">${escapeHtml(t("farm.state"))} *</label>
            <input id="f-state" class="input" required placeholder="e.g. Karnataka" value="${escapeHtml(plot.state || "Karnataka")}" />
          </div>
          <div class="field">
            <label for="f-pincode">${escapeHtml(t("farm.pincode"))} *</label>
            <input id="f-pincode" class="input mono" required pattern="[0-9]{6}" maxlength="6" inputmode="numeric" placeholder="e.g. 571401" value="${escapeHtml(plot.pincode || "")}" />
          </div>
        </div>
      </fieldset>

      <fieldset style="border:none;border-top:1px solid var(--border-subtle);padding:1rem 0 0;margin:0;">
        <legend style="font-weight:600;font-size:1.05rem;margin-bottom:0.75rem;color:var(--ink);">${escapeHtml(t("farm.section3"))}</legend>
        <div class="form-grid-2">
          <div class="field">
            <label for="f-soil">${escapeHtml(t("farm.soilType"))}</label>
            <select id="f-soil" class="input">
              ${soilSelectOptions
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s)}" ${s === currentSoil ? "selected" : ""}>${escapeHtml(s)}</option>`
                )
                .join("")}
            </select>
            <span style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(t("farm.soilHelp"))}</span>
          </div>
          <div class="field">
            <label>${escapeHtml(t("farm.autoAddrLabel"))}</label>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
              <button type="button" id="f-gps-btn" class="btn btn-secondary btn-sm">${escapeHtml(t("farm.useLocationBtn"))}</button>
            </div>
            <span style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.25rem;">${escapeHtml(t("farm.useLocationHelp"))}</span>
            <input id="f-gps-lat" type="hidden" value="${escapeHtml(plot.gps_latitude ?? "")}" />
            <input id="f-gps-lng" type="hidden" value="${escapeHtml(plot.gps_longitude ?? "")}" />
            <div id="f-geo-feedback" role="status" style="font-size:0.82rem;margin-top:0.35rem;color:var(--ink-muted);"></div>
          </div>
        </div>
      </fieldset>

      <div class="action-row" style="padding-top:0.5rem;">
        <button id="f-save-btn" type="submit" class="btn btn-primary">${isEdit ? "Update Farm Plot" : "Save Farm Plot"}</button>
        <a href="/farmer/farms" data-link class="btn btn-secondary">Cancel</a>
      </div>
    </form>
  `;

  container.querySelector("#f-gps-btn")?.addEventListener("click", () => {
    const gpsBtn = container.querySelector("#f-gps-btn");
    const feedbackEl = container.querySelector("#f-geo-feedback");
    if (!navigator.geolocation) {
      if (feedbackEl) feedbackEl.textContent = "Location services are not supported on this browser. Please enter the address manually.";
      return;
    }
    if (gpsBtn) {
      gpsBtn.disabled = true;
      gpsBtn.textContent = "Detecting address...";
    }
    if (feedbackEl) feedbackEl.textContent = "Requesting location permission...";

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        container.querySelector("#f-gps-lat").value = String(lat);
        container.querySelector("#f-gps-lng").value = String(lng);
        if (feedbackEl) feedbackEl.textContent = "Looking up farm address...";

        try {
          const geo = await apiRequest("/api/farm/reverse-geocode", {
            method: "POST",
            body: JSON.stringify({ latitude: lat, longitude: lng }),
          });
          const addr = geo.address || {};
          const fieldMap = [
            ["address_line1", "#f-addr1"],
            ["landmark", "#f-landmark"],
            ["village", "#f-village"],
            ["hobli", "#f-hobli"],
            ["taluk", "#f-taluk"],
            ["district", "#f-district"],
            ["state", "#f-state"],
            ["pincode", "#f-pincode"],
          ];
          const filledLabels = [];
          fieldMap.forEach(([key, sel]) => {
            const val = (addr[key] || "").trim();
            const input = container.querySelector(sel);
            if (!val || !input) return;
            const currentVal = input.value.trim();
            // Preserve manually entered values unless empty or default State
            if (!currentVal || (key === "state" && currentVal === "Karnataka")) {
              input.value = val;
              filledLabels.push(key.replaceAll("_", " "));
            }
          });
          const attrText = escapeHtml(geo.attribution || "Address data © OpenStreetMap contributors");
          if (filledLabels.length) {
            showToast("Farm address detected. Please review the details before saving.");
            if (feedbackEl) {
              feedbackEl.innerHTML = `<span class="badge badge-success">Farm address detected</span> Please review the details before saving. <span style="opacity:0.85;">${attrText}</span>`;
            }
          } else if (feedbackEl) {
            feedbackEl.innerHTML = `No address details were found for this location. Please enter the farm address manually. <span style="opacity:0.85;">${attrText}</span>`;
          }
        } catch (err) {
          if (feedbackEl) {
            feedbackEl.textContent = err?.message || "Could not look up the address automatically. Please enter the address manually.";
          }
        } finally {
          if (gpsBtn) {
            gpsBtn.disabled = false;
            gpsBtn.textContent = "Fill Address from Current Location";
          }
        }
      },
      (err) => {
        const msgMap = {
          1: "Location permission denied. Please enter the farm address manually.",
          2: "Location is unavailable right now. Please enter the farm address manually.",
          3: "Location request timed out. Please try again or enter the address manually.",
        };
        if (feedbackEl) {
          feedbackEl.textContent = msgMap[err?.code] || "Could not detect your location. Please enter the address manually.";
        }
        if (gpsBtn) {
          gpsBtn.disabled = false;
          gpsBtn.textContent = "Fill Address from Current Location";
        }
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });

  container.querySelector("#farm-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = container.querySelector("#farm-err");
    errBox.innerHTML = "";

    const plot_name = container.querySelector("#f-name").value.trim();
    const survey_number = container.querySelector("#f-survey").value.trim();
    const hissa_number = container.querySelector("#f-hissa").value.trim();
    const areaRaw = container.querySelector("#f-area").value;
    const area = Number(areaRaw);
    const address_line1 = container.querySelector("#f-addr1").value.trim();
    const landmark = container.querySelector("#f-landmark").value.trim();
    const village = container.querySelector("#f-village").value.trim();
    const hobli = container.querySelector("#f-hobli").value.trim();
    const taluk = container.querySelector("#f-taluk").value.trim();
    const district = container.querySelector("#f-district").value.trim();
    const state = container.querySelector("#f-state").value.trim();
    const pincode = container.querySelector("#f-pincode").value.trim();
    const soil_type = container.querySelector("#f-soil").value || "Not Sure";
    const latRaw = container.querySelector("#f-gps-lat").value.trim();
    const lngRaw = container.querySelector("#f-gps-lng").value.trim();

    if (!plot_name) {
      errBox.innerHTML = renderAlert("Please enter a plot name.");
      return;
    }
    if (!survey_number) {
      errBox.innerHTML = renderAlert("Please enter a survey number.");
      return;
    }
    if (!areaRaw || Number.isNaN(area) || area <= 0) {
      errBox.innerHTML = renderAlert("Area must be a positive number in acres (e.g. 2.5).");
      return;
    }
    if (!address_line1 || !village || !hobli || !taluk || !district || !state || !pincode) {
      errBox.innerHTML = renderAlert("Please complete all required farm address fields.");
      return;
    }
    if (!/^\d{6}$/.test(pincode)) {
      errBox.innerHTML = renderAlert("PIN Code must be a 6-digit number (e.g. 571401).");
      return;
    }

    const payload = {
      plot_name,
      survey_number,
      hissa_number: hissa_number || null,
      area,
      area_unit: "Acres",
      address_line1,
      landmark,
      village,
      hobli,
      taluk,
      district,
      state,
      pincode,
      soil_type,
      gps_latitude: latRaw === "" ? null : Number(latRaw),
      gps_longitude: lngRaw === "" ? null : Number(lngRaw),
    };

    const btn = container.querySelector("#f-save-btn");
    if (btn) btn.disabled = true;
    try {
      if (isEdit) {
        await apiRequest(`/api/farm/plots/${plotId}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Farm plot updated.");
      } else {
        await apiRequest("/api/farm/plots", { method: "POST", body: JSON.stringify(payload) });
        showToast("Farm plot added.");
      }
      navigate("/farmer/farms");
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message);
      if (btn) btn.disabled = false;
    }
  });
}

// 4. Request Soil Testing (/farmer/requests/new)
export async function renderFarmerRequestNew(container, user, { navigate, pathname }) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Preparing request form...</div>`;
  let plots = [];
  let addresses = [];
  try {
    const [pRes, aRes] = await Promise.all([
      apiRequest("/api/farm/plots"),
      apiRequest(`/api/farmers/${user.id}/delivery-addresses`),
    ]);
    plots = pRes.plots || [];
    addresses = aRes.addresses || [];
  } catch {
    // Allow manual entry
  }

  const formatPlotAddress = (p) =>
    [p.address_line1, p.landmark, p.village, p.hobli, p.taluk, p.district, p.state, p.pincode].filter(Boolean).join(", ");

  const preselectedPlotId = new URLSearchParams(window.location.search).get("plot_id") || "";
  const preselectedPlot = plots.find((p) => String(p.id) === String(preselectedPlotId));
  const prefilledLand = preselectedPlot
    ? `${preselectedPlot.plot_name} (${preselectedPlot.area} ${preselectedPlot.area_unit || "Acres"}, ${preselectedPlot.soil_type || "soil"})`
    : "";
  const prefilledCollectionAddr = preselectedPlot ? formatPlotAddress(preselectedPlot) : "";

  const defaultAddr = addresses.find((a) => a.is_default) || addresses[0];
  const formatSavedPostal = (a) =>
    [a.house_details, a.street_or_village, a.taluk, a.district, a.pincode].filter(Boolean).join(", ");

  const state = {
    step: 0,
    plot_id: preselectedPlotId,
    land_details: prefilledLand,
    address: prefilledCollectionAddr,
    report_delivery_preference: "DIGITAL",
    delivery_address_id: defaultAddr ? String(defaultAddr.id) : "",
    preferred_delivery_date: "",
    preferred_delivery_time: "",
    submitting: false,
    error: "",
  };

  const getSteps = () =>
    state.report_delivery_preference === "PHYSICAL"
      ? [t("wizard.stepFarmShort"), t("wizard.stepPrefShort"), t("wizard.stepDeliveryShort"), t("wizard.stepReviewShort")]
      : [t("wizard.stepFarmShort"), t("wizard.stepPrefShort"), t("wizard.stepReviewShort")];

  const renderWizard = () => {
    const steps = getSteps();
    const isDigital = state.report_delivery_preference === "DIGITAL";
    const stepKey =
      state.step === 0
        ? "farm"
        : state.step === 1
        ? "preference"
        : !isDigital && state.step === 2
        ? "delivery"
        : "review";

    const selectedPostal = addresses.find((a) => String(a.id) === String(state.delivery_address_id));

    let stepBody = "";
    if (stepKey === "farm") {
      stepBody = `
        <div class="form-stack">
          <div>
            <h2 style="font-size:1.15rem;margin:0;">${escapeHtml(t("wizard.step1Title"))}</h2>
            <p class="page-subtitle" style="margin-top:0.2rem;">${escapeHtml(t("wizard.step1Sub"))}</p>
          </div>
          ${
            plots.length
              ? `<div class="field">
                  <label for="r-plot-prefill">${escapeHtml(t("wizard.selectSavedPlot"))}</label>
                  <select id="r-plot-prefill">
                    <option value="">${escapeHtml(t("wizard.enterManually"))}</option>
                    ${plots
                      .map(
                        (p) =>
                          `<option value="${p.id}" ${String(p.id) === String(state.plot_id) ? "selected" : ""} data-summary="${escapeHtml(p.plot_name)} (${escapeHtml(p.area)} ${escapeHtml(p.area_unit || "Acres")}, ${escapeHtml(p.soil_type || "soil")})" data-location="${escapeHtml(formatPlotAddress(p))}">${escapeHtml(p.plot_name)} — ${escapeHtml(p.area)} ${escapeHtml(p.area_unit || "Acres")}</option>`
                      )
                      .join("")}
                  </select>
                </div>`
              : ""
          }
          <div class="field">
            <label for="r-land">${escapeHtml(t("wizard.landDetails"))} *</label>
            <input id="r-land" class="input" required value="${escapeHtml(state.land_details)}" placeholder="${escapeHtml(t("wizard.landPlaceholder"))}" />
          </div>
          <div class="field">
            <label for="r-addr">${escapeHtml(t("wizard.collectionLocation"))} *</label>
            <input id="r-addr" class="input" required value="${escapeHtml(state.address)}" placeholder="${escapeHtml(t("wizard.collectionPlaceholder"))}" />
            <span class="field-hint">${escapeHtml(t("wizard.collectionHelp"))}</span>
          </div>
          <div class="action-row" style="padding-top:0.5rem;">
            <button type="button" id="w-next" class="btn btn-primary">${escapeHtml(t("common.continue"))}</button>
          </div>
        </div>
      `;
    } else if (stepKey === "preference") {
      stepBody = `
        <div class="form-stack">
          <div>
            <h2 style="font-size:1.15rem;margin:0;">${escapeHtml(t("wizard.step2Title"))}</h2>
            <p class="page-subtitle" style="margin-top:0.2rem;">${escapeHtml(t("wizard.step2Sub"))}</p>
          </div>
          <div class="choice-grid">
            <label class="choice-card ${isDigital ? "is-selected" : ""}">
              <input type="radio" name="r-delivery" value="DIGITAL" id="r-delivery-digital" ${isDigital ? "checked" : ""} />
              <span>
                <strong>${escapeHtml(t("wizard.digitalTitle"))}</strong>
                <span class="choice-card-desc">${escapeHtml(t("wizard.digitalDesc"))}</span>
              </span>
            </label>
            <label class="choice-card ${!isDigital ? "is-selected" : ""}">
              <input type="radio" name="r-delivery" value="PHYSICAL" id="r-delivery-physical" ${!isDigital ? "checked" : ""} />
              <span>
                <strong>${escapeHtml(t("wizard.physicalTitle"))}</strong>
                <span class="choice-card-desc">${escapeHtml(t("wizard.physicalDesc"))}</span>
              </span>
            </label>
          </div>
          <div class="action-row" style="padding-top:0.5rem;">
            <button type="button" id="w-back" class="btn btn-secondary">${escapeHtml(t("common.back"))}</button>
            <button type="button" id="w-next" class="btn btn-primary">${escapeHtml(t("common.continue"))}</button>
          </div>
        </div>
      `;
    } else if (stepKey === "delivery") {
      stepBody = `
        <div class="form-stack">
          <div>
            <h2 style="font-size:1.15rem;margin:0;">${escapeHtml(t("wizard.step3Title"))}</h2>
            <p class="page-subtitle" style="margin-top:0.2rem;">${escapeHtml(t("wizard.step3Sub"))}</p>
          </div>
          <div class="field">
            <label for="r-addr-select">${escapeHtml(t("wizard.postalAddrLabel"))} *</label>
            ${
              addresses.length
                ? `<select id="r-addr-select" required>
                    <option value="">${escapeHtml(t("wizard.postalAddrChoose"))}</option>
                    ${addresses
                      .map((a) => {
                        const txt = formatSavedPostal(a);
                        return `<option value="${a.id}" ${String(a.id) === String(state.delivery_address_id) ? "selected" : ""}>${escapeHtml(a.recipient_name)} — ${escapeHtml(txt)}</option>`;
                      })
                      .join("")}
                  </select>`
                : `<div class="panel-muted" style="font-size:0.86rem;">
                    ${escapeHtml(t("wizard.noPostalAddr"))} <a href="/farmer/profile" data-link>${escapeHtml(t("wizard.addPostalLink"))}</a> ${escapeHtml(t("wizard.orChooseDigital"))}
                  </div>`
            }
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="r-delivery-date">${escapeHtml(t("wizard.deliveryDateLabel"))} *</label>
              <input id="r-delivery-date" class="input" type="date" required value="${escapeHtml(state.preferred_delivery_date)}" />
            </div>
            <div class="field">
              <label for="r-delivery-time">${escapeHtml(t("wizard.deliveryTimeLabel"))} *</label>
              <select id="r-delivery-time" required>
                <option value="">${escapeHtml(t("wizard.timeChoose"))}</option>
                <option value="09:00-12:00" ${state.preferred_delivery_time === "09:00-12:00" ? "selected" : ""}>${escapeHtml(t("wizard.timeMorning"))}</option>
                <option value="14:00-17:00" ${state.preferred_delivery_time === "14:00-17:00" ? "selected" : ""}>${escapeHtml(t("wizard.timeAfternoon"))}</option>
              </select>
            </div>
          </div>
          <span class="field-hint">${escapeHtml(t("wizard.deliveryNote"))}</span>
          <div class="action-row" style="padding-top:0.5rem;">
            <button type="button" id="w-back" class="btn btn-secondary">${escapeHtml(t("common.back"))}</button>
            <button type="button" id="w-next" class="btn btn-primary">${escapeHtml(t("common.continue"))}</button>
          </div>
        </div>
      `;
    } else {
      const reviewStepNum = steps.length;
      stepBody = `
        <div class="form-stack">
          <div>
            <h2 style="font-size:1.15rem;margin:0;">${escapeHtml(t("wizard.reviewTitle", { step: reviewStepNum }))}</h2>
            <p class="page-subtitle" style="margin-top:0.2rem;">${escapeHtml(t("wizard.reviewSub"))}</p>
          </div>
          <div class="panel-muted" style="display:flex;flex-direction:column;gap:0.5rem;font-size:0.92rem;">
            <div><strong>${escapeHtml(t("wizard.landDetails"))}:</strong> ${escapeHtml(state.land_details)}</div>
            <div><strong>${escapeHtml(t("wizard.collectionLocation"))}:</strong> ${escapeHtml(state.address)}</div>
            <div><strong>${escapeHtml(t("wizard.reviewPrefLabel"))}:</strong> ${escapeHtml(isDigital ? t("wizard.digitalTitle") : t("wizard.physicalTitle"))}</div>
            ${
              !isDigital
                ? `<div><strong>${escapeHtml(t("wizard.postalAddrLabel"))}:</strong> ${escapeHtml(selectedPostal ? `${selectedPostal.recipient_name} — ${formatSavedPostal(selectedPostal)}` : "—")}</div>
                   <div><strong>${escapeHtml(t("wizard.deliveryDateLabel"))}:</strong> ${escapeHtml(state.preferred_delivery_date)} &middot; ${escapeHtml(state.preferred_delivery_time)}</div>`
                : ""
            }
          </div>
          <p class="field-hint" style="margin:0;">${escapeHtml(t("wizard.reviewAfterNote"))}</p>
          <div class="action-row" style="padding-top:0.5rem;">
            <button type="button" id="w-back" class="btn btn-secondary" ${state.submitting ? "disabled" : ""}>${escapeHtml(t("common.back"))}</button>
            <button type="button" id="w-submit" class="btn btn-primary" ${state.submitting ? "disabled" : ""}>${escapeHtml(state.submitting ? t("wizard.submittingBtn") : t("wizard.submitBtn"))}</button>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("wizard.pageTitle"))}</h1>
          <p class="page-subtitle">${escapeHtml(t("wizard.pageSub"))}</p>
        </div>
      </div>
      ${renderStepProgress(steps, state.step)}
      <div id="req-err">${state.error ? renderAlert(state.error) : ""}</div>
      <div class="desk-grid" style="align-items:start;">
        <div class="panel" id="wizard-card">
          ${stepBody}
        </div>
        <aside class="panel" aria-label="Collection Preparation">
          <img src="/static/images/soil-sample.jpg" alt="Sealed soil sample collected from agricultural farmland" class="wizard-aside-img" loading="lazy" />
          <h2 style="font-size:1.05rem;">What happens next?</h2>
          <ul style="margin:0.5rem 0 0;padding-left:1.1rem;font-size:0.88rem;color:var(--ink-muted);display:flex;flex-direction:column;gap:0.4rem;">
            <li>An administrator reviews your request and assigns a field worker.</li>
            <li>A technician visits your farm to collect and label a composite soil core.</li>
            <li>Once the lab uploads your PDF and an admin approves it, you can read it in My Reports.</li>
          </ul>
        </aside>
      </div>
    `;

    // Bind step-specific controls
    container.querySelector("#r-plot-prefill")?.addEventListener("change", (e) => {
      const opt = e.target.selectedOptions?.[0];
      state.plot_id = e.target.value;
      if (opt?.dataset?.summary) {
        state.land_details = opt.dataset.summary;
        const landEl = container.querySelector("#r-land");
        if (landEl) landEl.value = state.land_details;
      }
      if (opt?.dataset?.location) {
        state.address = opt.dataset.location;
        const addrEl = container.querySelector("#r-addr");
        if (addrEl) addrEl.value = state.address;
      }
    });

    container.querySelectorAll('input[name="r-delivery"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        state.report_delivery_preference = e.target.value;
        state.error = "";
        renderWizard();
      });
    });

    container.querySelector("#w-back")?.addEventListener("click", () => {
      if (stepKey === "farm") {
        state.land_details = container.querySelector("#r-land")?.value.trim() || "";
        state.address = container.querySelector("#r-addr")?.value.trim() || "";
      } else if (stepKey === "delivery") {
        state.delivery_address_id = container.querySelector("#r-addr-select")?.value || "";
        state.preferred_delivery_date = container.querySelector("#r-delivery-date")?.value || "";
        state.preferred_delivery_time = container.querySelector("#r-delivery-time")?.value || "";
      }
      state.error = "";
      state.step = Math.max(0, state.step - 1);
      renderWizard();
    });

    container.querySelector("#w-next")?.addEventListener("click", () => {
      state.error = "";
      if (stepKey === "farm") {
        state.land_details = container.querySelector("#r-land")?.value.trim() || "";
        state.address = container.querySelector("#r-addr")?.value.trim() || "";
        if (!state.land_details) {
          state.error = "Please enter your land and crop details.";
          renderWizard();
          return;
        }
        if (!state.address) {
          state.error = "Please enter your farm / collection location.";
          renderWizard();
          return;
        }
      } else if (stepKey === "delivery") {
        state.delivery_address_id = container.querySelector("#r-addr-select")?.value || "";
        state.preferred_delivery_date = container.querySelector("#r-delivery-date")?.value || "";
        state.preferred_delivery_time = container.querySelector("#r-delivery-time")?.value || "";
        if (!state.delivery_address_id) {
          state.error = "Please select a postal delivery address, or go back and choose Digital PDF only.";
          renderWizard();
          return;
        }
        if (!state.preferred_delivery_date || !state.preferred_delivery_time) {
          state.error = "Please select both a preferred report delivery date and time slot.";
          renderWizard();
          return;
        }
      }
      state.step = Math.min(getSteps().length - 1, state.step + 1);
      renderWizard();
    });

    container.querySelector("#w-submit")?.addEventListener("click", async () => {
      if (state.submitting) return;
      state.submitting = true;
      state.error = "";
      renderWizard();
      try {
        const res = await apiRequest("/api/appointments", {
          method: "POST",
          body: JSON.stringify({
            land_details: state.land_details,
            address: state.address,
            report_delivery_preference: state.report_delivery_preference,
            ...(state.plot_id ? { plot_id: Number(state.plot_id) } : {}),
            ...(state.report_delivery_preference === "PHYSICAL"
              ? {
                  delivery_address_id: Number(state.delivery_address_id),
                  preferred_delivery_date: state.preferred_delivery_date,
                  preferred_delivery_time: state.preferred_delivery_time,
                }
              : {}),
          }),
        });
        const apptId = res.appointment?.id || res.appointment_id;
        showToast("Soil-testing request submitted.");
        navigate(apptId ? `/farmer/requests/${apptId}/confirmation` : "/farmer/requests");
      } catch (err) {
        state.submitting = false;
        state.error = err.message;
        renderWizard();
      }
    });
  };

  renderWizard();
}

// 5. Request Confirmation (/farmer/requests/:id/confirmation)
export async function renderFarmerRequestConfirmation(container, { apptId, pathname }) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading confirmation...</div>`;
  try {
    const res = await apiRequest(`/api/appointments/${apptId}`);
    const a = res.appointment || res;
    const isDigital = a.report_delivery_preference === "DIGITAL";
    const confirmSteps = isDigital
      ? ["Farm & Collection", "Report Preference", "Submitted"]
      : ["Farm & Collection", "Report Preference", "Delivery Details", "Submitted"];
    container.innerHTML = `
      ${farmerSubnav(pathname)}
      ${renderStepProgress(confirmSteps, confirmSteps.length)}
      <section class="panel">
        ${statusBadge(a.status)}
        <h1 style="margin-top:0.75rem;">Request #${a.id} Received</h1>
        <p class="page-subtitle">
          Your request is currently <strong>${escapeHtml(a.status)}</strong>. An administrator will review it and assign a field worker for soil sample collection.
        </p>
        <div class="panel-muted" style="margin:1.25rem 0;">
          <div><strong>Land:</strong> ${escapeHtml(a.land_details)}</div>
          <div><strong>Farm / Collection Location:</strong> ${escapeHtml(a.address || "—")}</div>
          <div><strong>Report Delivery:</strong> ${isDigital ? "Digital PDF only" : "Printed copy + Digital PDF"}</div>
          ${
            !isDigital && a.preferred_delivery_date
              ? `<div><strong>Preferred Report Delivery:</strong> ${escapeHtml(a.preferred_delivery_date)}${a.preferred_delivery_time ? ` &middot; ${escapeHtml(a.preferred_delivery_time)}` : ""}</div>`
              : ""
          }
        </div>
        <div class="action-row">
          <a href="/farmer/requests/${a.id}" data-link class="btn btn-primary">Track Request Progress</a>
          <a href="/farmer/requests" data-link class="btn btn-secondary">View All Requests</a>
        </div>
      </section>
    `;
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 6. My Requests (/farmer/requests)
export async function renderFarmerRequests(container, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading requests...</div>`;
  try {
    const res = await apiRequest("/api/appointments");
    const appointments = res.appointments || [];
    let search = "";
    let statusFilter = "";

    const renderList = () => {
      const filtered = appointments.filter((a) => {
        const matchStatus = !statusFilter || a.status === statusFilter;
        const matchSearch =
          !search ||
          String(a.id).includes(search) ||
          (a.land_details || "").toLowerCase().includes(search) ||
          (a.address || "").toLowerCase().includes(search);
        return matchStatus && matchSearch;
      });
      const listEl = container.querySelector("#req-list-body");
      listEl.innerHTML = filtered.length
        ? filtered
            .map(
              (a) => `<div class="list-row">
                <div>
                  <a href="/farmer/requests/${a.id}" data-link><strong>Request #${a.id}</strong></a>
                  <div style="font-size:0.875rem;color:var(--ink-muted);">${escapeHtml(a.land_details)} &middot; ${escapeHtml(a.preferred_date)} (${escapeHtml(a.preferred_time || a.time_slot || "")})</div>
                </div>
                <div class="action-row">
                  ${statusBadge(a.status)}
                  <a href="/farmer/requests/${a.id}" data-link class="btn btn-secondary btn-sm">Details &amp; Tracking</a>
                </div>
              </div>`
            )
            .join("")
        : renderEmptyState({
            title: "No matching requests",
            message: "Adjust your search or submit a new soil-testing request.",
            actionHtml: `<a href="/farmer/requests/new" data-link class="btn btn-primary btn-sm">Request Soil Testing</a>`,
          });
    };

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <h1>My Soil-Testing Requests</h1>
          <p class="page-subtitle">Search and filter your requests, or open any request for 13-stage tracking.</p>
        </div>
        <a href="/farmer/requests/new" data-link class="btn btn-primary">New Request</a>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <input id="req-search" class="input" type="search" placeholder="Search by request ID, land details, or address..." />
          <select id="req-status">
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Completed">Completed</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
        <div id="req-list-body"></div>
      </div>
    `;

    renderList();
    container.querySelector("#req-search").addEventListener("input", (e) => {
      search = e.target.value.trim().toLowerCase();
      renderList();
    });
    container.querySelector("#req-status").addEventListener("change", (e) => {
      statusFilter = e.target.value;
      renderList();
    });
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

function formatRoleLabel(role) {
  const map = {
    farmer: "Farmer",
    field_worker: "Field Technician",
    lab_staff: "Laboratory Staff",
    admin: "Operations Admin",
    operator: "Service Desk Operator",
    advisor: "Agricultural Advisor",
    system: "System",
  };
  return map[role] || (role ? String(role).replaceAll("_", " ") : "Operations");
}

function formatEtaDateRange(eta) {
  if (!eta || !eta.date_start) return null;
  if (eta.date_end && eta.date_end !== eta.date_start) {
    return `${eta.date_start} to ${eta.date_end}`;
  }
  return eta.date_start;
}

// 7. Request Details & 13-Stage Collection Tracking (/farmer/requests/:id)
export async function renderFarmerRequestDetail(container, { apptId, pathname }) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">Loading 13-stage tracking timeline...</div>`;
  try {
    const [res, reportsRes] = await Promise.all([
      apiRequest(`/api/tracking/appointment/${apptId}`),
      apiRequest("/api/farmer/reports").catch(() => ({ reports: [] })),
    ]);
    const t = res.timeline || {};
    const appt = t.appointment || {};
    const sample = t.sample || {};
    const stages = t.stages || t.events || [];
    const lastCp = t.last_checkpoint || {};
    const eta = t.eta || { status: "NOT_AVAILABLE" };
    const recentUpdates = t.recent_updates || [];
    const uploadedReport = (reportsRes.reports || []).find((r) => String(r.appointment_id) === String(appt.id || apptId));
    const hasUploadedReport = Boolean(uploadedReport);

    const completedCount = stages.filter((s) => s.status === "COMPLETED").length;
    const currentStageNum = Number(t.current_stage || lastCp.stage_number || 1);
    const beamRatio = Math.max(0.06, Math.min(1, completedCount / Math.max(1, stages.length || 13)));

    const etaRangeText = formatEtaDateRange(eta);
    const isEtaReady = hasUploadedReport;

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <span class="fj-step-tag">Sample Journey &amp; Checkpoint Tracking</span>
          <h1 style="margin-top:0.2rem;">Request #${escapeHtml(appt.id || apptId)}</h1>
          <p class="page-subtitle">Real-time status across all 13 verified collection, laboratory, and report delivery stages.</p>
        </div>
        <div class="action-row">
          <a href="/farmer/requests" data-link class="btn btn-secondary btn-sm">All Requests</a>
          ${hasUploadedReport ? `<a href="/farmer/reports/${appt.id}" data-link class="btn btn-primary btn-sm">View Soil Report</a>` : ""}
        </div>
      </div>

      <!-- Section A: Sample Identity -->
      <section class="panel tracking-identity-card" aria-label="Sample Identity">
        <div class="tracking-identity-main">
          <div class="tracking-identity-grid">
            <div>
              <span class="tracking-kicker">Request Number</span>
              <strong class="mono">#${escapeHtml(appt.id || apptId)}</strong>
            </div>
            <div>
              <span class="tracking-kicker">Sample Identifier</span>
              <strong class="mono">${escapeHtml(sample.sample_code || t.sample_code || "Pending Assignment")}</strong>
            </div>
            <div>
              <span class="tracking-kicker">Farm / Plot</span>
              <strong>${escapeHtml(appt.plot_name || appt.land_details || "—")}</strong>
            </div>
            ${
              appt.crop_type
                ? `<div>
                    <span class="tracking-kicker">Crop</span>
                    <strong>${escapeHtml(appt.crop_type)}</strong>
                  </div>`
                : ""
            }
            <div>
              <span class="tracking-kicker">Request Date</span>
              <strong class="mono">${escapeHtml((appt.created_at || appt.preferred_date || "—").slice(0, 10))}</strong>
            </div>
            <div>
              <span class="tracking-kicker">Current Sample Status</span>
              <div>${statusBadge(sample.sample_status || appt.status || "Pending")}</div>
            </div>
          </div>
          ${renderLinearProgress({ value: completedCount, max: stages.length || 13, label: "13-Stage Completion" })}
        </div>
        <div class="tracking-identity-gauge">
          ${renderCircularProgress({ value: completedCount, max: stages.length || 13, label: "Stages" })}
        </div>
      </section>

      <!-- Section B + D + E: Checkpoint, Next Step & Estimated Report Availability -->
      <div class="tracking-top-grid">
        <section class="panel checkpoint-spotlight" aria-label="Current Checkpoint">
          <div class="tracking-section-head">
            <span class="fj-step-tag">Current Confirmed Stage</span>
            ${statusBadge(stages[currentStageNum - 1]?.status || "IN_PROGRESS")}
          </div>
          <h2 style="margin-top:0.35rem;">${escapeHtml(lastCp.title || `Stage ${currentStageNum}`)}</h2>
          <dl class="checkpoint-meta">
            <div>
              <dt>Last confirmed checkpoint</dt>
              <dd>${
                lastCp.checkpoint_location
                  ? escapeHtml(lastCp.checkpoint_location)
                  : `Location not separately recorded — latest confirmed stage: ${escapeHtml(lastCp.title || "Recorded")}`
              }</dd>
            </div>
            <div>
              <dt>Last updated</dt>
              <dd class="mono">${escapeHtml(lastCp.timestamp || appt.updated_at || appt.created_at || "Not recorded yet")}</dd>
            </div>
            <div>
              <dt>Recorded by</dt>
              <dd>${escapeHtml(formatRoleLabel(lastCp.actor_role))} &middot; ${escapeHtml(lastCp.department || "Operations")}</dd>
            </div>
          </dl>

          <div class="next-step-panel" aria-label="What Happens Next">
            <span class="tracking-kicker">What Happens Next</span>
            <p>${escapeHtml(lastCp.next_step_description || "Tracking updates will appear as your sample advances.")}</p>
            ${
              lastCp.next_stage_title
                ? `<div class="next-step-chip">Next stage: Stage ${escapeHtml(lastCp.next_stage_number)} &mdash; ${escapeHtml(lastCp.next_stage_title)}</div>`
                : ""
            }
          </div>
        </section>

        <section class="panel eta-panel" aria-label="Estimated Report Availability">
          <div class="tracking-section-head">
            <span class="fj-step-tag">Estimated Report Availability</span>
            ${statusBadge(isEtaReady ? "READY" : eta.status || "NOT_AVAILABLE")}
          </div>
          ${
            hasUploadedReport
              ? `<div class="eta-value">Report Published &amp; Ready</div>
                 <p class="eta-desc">Your soil health report PDF has been uploaded and is ready to view.</p>
                 <div style="margin-top:0.85rem;">
                   <a href="/farmer/reports/${escapeHtml(appt.id || apptId)}" data-link class="btn btn-primary btn-sm">Open Soil Health Report</a>
                 </div>`
              : appt.status === "Completed" || eta.status === "READY"
              ? `<div class="eta-value">Testing Authorized &mdash; PDF Pending</div>
                 <p class="eta-desc">Laboratory analysis is authorized. Your PDF report file is awaiting administrator upload.</p>
                 <p class="eta-disclaimer">You will be able to download the PDF from My Reports as soon as it is uploaded.</p>`
              : etaRangeText
              ? `<div class="eta-value">${escapeHtml(etaRangeText)}</div>
                 ${eta.note ? `<p class="eta-desc">${escapeHtml(eta.note)}</p>` : ""}
                 <dl class="checkpoint-meta" style="margin-top:0.75rem;">
                   <div>
                     <dt>Estimate status</dt>
                     <dd>${eta.status === "DELAYED" ? "Delayed — Revised by laboratory" : "Scheduled estimate"}</dd>
                   </div>
                   <div>
                     <dt>Last updated</dt>
                     <dd class="mono">${escapeHtml(eta.updated_at || "—")} (${escapeHtml(formatRoleLabel(eta.updated_by_role))})</dd>
                   </div>
                 </dl>
                 <p class="eta-disclaimer">This is a laboratory estimate based on current sample intake, not a guaranteed completion date.</p>`
              : `<div class="eta-value eta-unavailable">Estimate not available yet</div>
                 <p class="eta-desc">Laboratory staff will post an estimated report-ready date once your sample is checked in at the laboratory.</p>
                 <p class="eta-disclaimer">Estimates are only published by authorized laboratory staff after physical sample receipt.</p>`
          }
        </section>
      </div>

      <!-- Section C + F: 13-Stage Journey Timeline & Recent Updates -->
      <div class="tracking-body-grid">
        <section class="panel" aria-label="13-Stage Soil Sample Journey">
          <div class="tracking-section-head" style="margin-bottom:1rem;">
            <div>
              <h2>13-Stage Soil Sample Journey</h2>
              <p class="page-subtitle" style="margin-top:0.15rem;">Verified progression from booking through collection, laboratory analysis, and report delivery.</p>
            </div>
          </div>
          ${
            stages.length
              ? `<div class="journey-timeline" style="--beam-ratio:${beamRatio.toFixed(3)};">
                  <div class="journey-rail" aria-hidden="true"><div class="journey-rail-fill"></div></div>
                  ${stages
                    .map((s) => {
                      const rawStatus = String(s.status || "PENDING").toUpperCase();
                      const isCurrent = s.stage_number === currentStageNum && rawStatus !== "COMPLETED";
                      const stateClass =
                        rawStatus === "FAILED"
                          ? "is-attention"
                          : rawStatus === "COMPLETED"
                          ? "is-completed"
                          : isCurrent || rawStatus === "IN_PROGRESS"
                          ? "is-current"
                          : "is-upcoming";
                      const stateLabel =
                        rawStatus === "FAILED"
                          ? "Attention"
                          : rawStatus === "COMPLETED"
                          ? "Completed"
                          : isCurrent || rawStatus === "IN_PROGRESS"
                          ? "Current"
                          : "Upcoming";
                      const noteParts = [];
                      if (s.details?.depth_cm) noteParts.push(`Depth: ${s.details.depth_cm} cm`);
                      if (s.details?.appearance) noteParts.push(s.details.appearance);
                      if (s.details?.notes) noteParts.push(s.details.notes);
                      if (s.details?.worker_name) noteParts.push(`Technician: ${s.details.worker_name}`);
                      return `
                        <article class="journey-item ${stateClass}">
                          <div class="journey-dot" aria-hidden="true">${rawStatus === "COMPLETED" ? "&#10003;" : escapeHtml(s.stage_number)}</div>
                          <div class="journey-card">
                            <div class="journey-card-head">
                              <div>
                                <span class="journey-stage-num">Stage ${escapeHtml(s.stage_number)} &middot; ${escapeHtml(s.department || "Operations")}</span>
                                <h3>${escapeHtml(s.title || s.stage_name || `Stage ${s.stage_number}`)}</h3>
                              </div>
                              <span class="journey-state-pill ${stateClass}">${escapeHtml(stateLabel)}</span>
                            </div>
                            ${s.description ? `<p class="journey-desc">${escapeHtml(s.description)}</p>` : ""}
                            <div class="journey-meta-row">
                              ${s.timestamp ? `<span class="mono">Recorded: ${escapeHtml(s.timestamp)}</span>` : `<span>Pending</span>`}
                              ${s.checkpoint_location ? `<span>Checkpoint: <strong>${escapeHtml(s.checkpoint_location)}</strong></span>` : ""}
                              ${noteParts.length ? `<span>${escapeHtml(noteParts.join(" · "))}</span>` : ""}
                            </div>
                          </div>
                        </article>
                      `;
                    })
                    .join("")}
                </div>`
              : renderEmptyState({
                  title: "Timeline stages pending",
                  message: "Tracking events will appear as your sample moves through collection and laboratory testing.",
                })
          }
        </section>

        <aside class="panel" aria-label="Recent Updates">
          <div class="tracking-section-head" style="margin-bottom:0.85rem;">
            <div>
              <h2>Recent Updates</h2>
              <p class="page-subtitle" style="margin-top:0.15rem;">Latest recorded checkpoints and staff actions.</p>
            </div>
          </div>
          ${renderAnimatedList(
            recentUpdates,
            (u) => `
              <div class="update-item-head">
                <strong>${escapeHtml(u.title || `Stage ${u.stage_number}`)}</strong>
                <span class="mono update-time">${escapeHtml(u.timestamp || "")}</span>
              </div>
              <p class="update-desc">${escapeHtml(u.description || "")}</p>
              <div class="update-meta">
                <span>${escapeHtml(formatRoleLabel(u.actor_role))}</span>
                ${u.checkpoint_location ? `<span>&middot; ${escapeHtml(u.checkpoint_location)}</span>` : ""}
              </div>
            `,
            renderEmptyState({
              title: "No recorded updates yet",
              message: "Updates will appear here as field and laboratory teams log milestones.",
            })
          )}
        </aside>
      </div>
    `;

    animateCircularProgress(container);
    animateJourneyBeam(container);
    animateListItems(container);
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 8. My Reports (/farmer/reports)
export async function renderFarmerReports(container, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">${escapeHtml(t("farmer.loadingReports"))}</div>`;
  try {
    const res = await apiRequest("/api/farmer/reports");
    const reports = res.reports || [];
    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("farmer.reportsTitle"))}</h1>
          <p class="page-subtitle">${escapeHtml(t("farmer.reportsSubtitle"))}</p>
        </div>
      </div>
      <div class="panel">
        ${
          reports.length
            ? reports
                .map((r) => {
                  const approval = r.approval_status || "Approved";
                  const pref = r.report_delivery_preference || "PHYSICAL";
                  const physicalBlock =
                    pref === "PHYSICAL"
                      ? `<div style="font-size:0.84rem;color:var(--ink-muted);margin-top:0.25rem;">
                          <strong>${escapeHtml(t("farmer.reportPhysicalLabel"))}</strong> ${escapeHtml(r.dispatch_status || t("farmer.reportQueuedAfterApproval"))}
                          ${r.tracking_number ? ` &middot; <span class="mono">${escapeHtml(r.tracking_number)}</span>` : ""}
                          ${r.courier_service ? ` (${escapeHtml(r.courier_service)})` : ""}
                        </div>`
                      : "";
                  return `<div class="list-row">
                    <div>
                      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <strong>${escapeHtml(t("farmer.reportForRequest", { id: r.appointment_id }))}</strong>
                        ${statusBadge(approval)}
                        ${pref === "DIGITAL" ? `<span class="badge badge-info">${escapeHtml(t("farmer.reportDigitalBadge"))}</span>` : ""}
                      </div>
                      <div style="font-size:0.875rem;color:var(--ink-muted);margin-top:0.2rem;">
                        ${escapeHtml(r.original_filename || "soil-report.pdf")} &middot; ${escapeHtml(t("farmer.reportUploaded", { date: r.uploaded_at || "—" }))}
                      </div>
                      ${
                        approval === "Rejected" && r.rejection_reason
                          ? `<div style="font-size:0.84rem;color:var(--danger);margin-top:0.2rem;">${escapeHtml(t("farmer.reportNotePrefix"))}${escapeHtml(r.rejection_reason)}</div>`
                          : ""
                      }
                      ${physicalBlock}
                    </div>
                    <div class="action-row">
                      ${
                        r.is_downloadable !== false && approval === "Approved"
                          ? `<a href="/farmer/reports/${r.appointment_id}" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.reportViewPdf"))}</a>
                             <a href="/api/appointments/${r.appointment_id}/report/download" class="btn btn-primary btn-sm" target="_blank" rel="noopener">${escapeHtml(t("farmer.reportDownloadPdf"))}</a>`
                          : `<span style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(t("farmer.reportWaitApproval"))}</span>`
                      }
                    </div>
                  </div>`;
                })
                .join("")
            : renderEmptyState({
                title: t("farmer.reportsEmptyTitle"),
                message: t("farmer.reportsEmptyMsg"),
                actionHtml: `<a href="/farmer/requests" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.checkRequestStatus"))}</a>`,
              })
        }
      </div>
    `;
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 9. Soil Report Details (/farmer/reports/:id)
export async function renderFarmerReportDetail(container, { apptId, pathname }) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">${escapeHtml(t("farmer.loadingReport"))}</div>`;
  try {
    const res = await apiRequest(`/api/appointments/${apptId}/report`);
    const report = res.report || res;
    const downloadUrl = `/api/appointments/${apptId}/report/download`;
    const isApproved = !report.approval_status || report.approval_status === "Approved";

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("farmer.reportDetailTitle", { id: apptId }))}</h1>
          <p class="page-subtitle">${escapeHtml(report.original_filename || "soil-report.pdf")} &middot; ${escapeHtml(t("farmer.reportUploaded", { date: report.uploaded_at || "—" }))}</p>
        </div>
        <div class="action-row">
          ${isApproved ? `<a href="${downloadUrl}" class="btn btn-primary" target="_blank" rel="noopener">${escapeHtml(t("pdf.downloadBtn"))}</a>` : ""}
          <a href="/farmer/reports" data-link class="btn btn-secondary">${escapeHtml(t("farmer.reportBackToList"))}</a>
        </div>
      </div>
      <div class="panel" style="margin-bottom:1rem;">
        <p style="font-size:0.9rem;color:var(--ink-muted);margin:0;">
          ${escapeHtml(isApproved ? t("pdf.approvedNote") : t("pdf.pendingNote"))}
        </p>
        ${isApproved ? `<p style="font-size:0.86rem;color:var(--forest);margin:0.45rem 0 0;">${escapeHtml(t("pdf.shareHint"))}</p>` : ""}
      </div>
      <div class="panel">
        ${
          isApproved
            ? `<iframe title="${escapeHtml(t("pdf.previewTitle"))}" class="pdf-frame" src="${downloadUrl}"></iframe>`
            : renderEmptyState({
                title: report.approval_status === "Rejected" ? t("farmer.reportReturnedTitle") : t("farmer.reportPendingTitle"),
                message:
                  report.approval_status === "Rejected" && report.rejection_reason
                    ? `${t("farmer.reportNotePrefix")}${report.rejection_reason}`
                    : t("farmer.reportPendingMsg"),
                actionHtml: `<a href="/farmer/reports" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("farmer.reportBackToList"))}</a>`,
              })
        }
      </div>
    `;
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 10. Profile & Preferences (/farmer/profile)
export async function renderFarmerProfile(container, user, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}<div class="loading-state">${escapeHtml(t("farmer.loadingProfile"))}</div>`;
  try {
    const addrRes = await apiRequest(`/api/farmers/${user.id}/delivery-addresses`);
    const addresses = addrRes.addresses || [];

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("farmer.profileTitle"))}</h1>
          <p class="page-subtitle">${escapeHtml(t("farmer.profileSubtitle"))}</p>
        </div>
      </div>

      <div class="panel">
        <h2 style="margin-bottom:0.4rem;">${escapeHtml(t("lang.profileLabel"))}</h2>
        <p class="page-subtitle" style="margin-bottom:0.85rem;">${escapeHtml(t("lang.profileHelp"))}</p>
        ${renderLanguageSelector()}
      </div>

      <div class="panel">
        <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("farmer.profileIdentityTitle"))}</h2>
        <div class="form-grid-3">
          <div><small style="color:var(--ink-muted);">${escapeHtml(t("farmer.profileName"))}</small><div><strong>${escapeHtml(user.name)}</strong></div></div>
          <div><small style="color:var(--ink-muted);">${escapeHtml(t("farmer.profilePhone"))}</small><div class="mono"><strong>${escapeHtml(user.phone)}</strong></div></div>
          <div><small style="color:var(--ink-muted);">${escapeHtml(t("farmer.profileStatus"))}</small><div>${statusBadge(user.account_status || "ACTIVE")}</div></div>
        </div>
      </div>

      <div class="panel">
        <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("farmer.profileAddAddrTitle"))}</h2>
        <form id="addr-form" class="form-grid-2">
          <div class="field"><label for="ad-name">${escapeHtml(t("farmer.profileRecipientName"))} *</label><input id="ad-name" class="input" required value="${escapeHtml(user.name)}" /></div>
          <div class="field"><label for="ad-phone">${escapeHtml(t("farmer.profileRecipientPhone"))} *</label><input id="ad-phone" class="input" required value="${escapeHtml(user.phone)}" /></div>
          <div class="field"><label for="ad-house">${escapeHtml(t("farmer.profileHouse"))} *</label><input id="ad-house" class="input" required /></div>
          <div class="field"><label for="ad-village">${escapeHtml(t("farmer.profileVillage"))} *</label><input id="ad-village" class="input" required /></div>
          <div class="field"><label for="ad-district">${escapeHtml(t("farmer.profileDistrict"))} *</label><input id="ad-district" class="input" required /></div>
          <div class="field"><label for="ad-pin">${escapeHtml(t("farmer.profilePincode"))} *</label><input id="ad-pin" class="input" required pattern="[0-9]{6}" /></div>
          <div class="field" style="grid-column:1/-1;"><button type="submit" class="btn btn-primary">${escapeHtml(t("farmer.profileSaveAddr"))}</button></div>
        </form>
      </div>

      <div class="panel">
        <h2 style="margin-bottom:0.75rem;">${escapeHtml(t("farmer.profileSavedAddrsTitle"))}</h2>
        ${
          addresses.length
            ? addresses
                .map(
                  (a) => `<div class="list-row">
                    <div>
                      <strong>${escapeHtml(a.recipient_name)}</strong> ${a.is_default ? `<span class="badge badge-success">${escapeHtml(t("farmer.profileDefault"))}</span>` : ""}
                      <div style="font-size:0.875rem;color:var(--ink-muted);">${escapeHtml([a.house_details, a.street_or_village, a.district, a.pincode].filter(Boolean).join(", "))}</div>
                    </div>
                    <div class="action-row">
                      ${!a.is_default ? `<button class="btn btn-secondary btn-sm def-addr" data-id="${a.id}" type="button">${escapeHtml(t("farmer.profileSetDefault"))}</button>` : ""}
                      <button class="btn btn-danger btn-sm del-addr" data-id="${a.id}" type="button">${escapeHtml(t("common.delete"))}</button>
                    </div>
                  </div>`
                )
                .join("")
            : renderEmptyState({
                title: t("farmer.profileNoAddrsTitle"),
                message: t("farmer.profileNoAddrsMsg"),
              })
        }
      </div>
    `;

    container.querySelector("#addr-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiRequest(`/api/farmers/${user.id}/delivery-addresses`, {
          method: "POST",
          body: JSON.stringify({
            recipient_name: container.querySelector("#ad-name").value.trim(),
            recipient_phone: container.querySelector("#ad-phone").value.trim(),
            house_details: container.querySelector("#ad-house").value.trim(),
            street_or_village: container.querySelector("#ad-village").value.trim(),
            district: container.querySelector("#ad-district").value.trim(),
            state: "Karnataka",
            pincode: container.querySelector("#ad-pin").value.trim(),
            is_default: addresses.length === 0,
          }),
        });
        showToast("Delivery address saved.");
        renderFarmerProfile(container, user, pathname);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll(".def-addr").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await apiRequest(`/api/farmers/${user.id}/delivery-addresses/${btn.dataset.id}/default`, { method: "PUT" });
          showToast("Default address updated.");
          renderFarmerProfile(container, user, pathname);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    container.querySelectorAll(".del-addr").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const { confirmed } = await confirmAction({
          title: "Delete Delivery Address",
          message: "Are you sure you want to remove this postal delivery address?",
          confirmLabel: "Delete Address",
          danger: true,
        });
        if (!confirmed) return;
        try {
          await apiRequest(`/api/farmers/${user.id}/delivery-addresses/${btn.dataset.id}`, { method: "DELETE" });
          showToast("Address deleted.");
          renderFarmerProfile(container, user, pathname);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}


const ADVISORY_CATEGORIES = [
  "Crop Recommendation",
  "Soil Health",
  "Pest Control",
  "Fertilizer Application",
  "Irrigation",
  "General Advice",
];

function advisoryStatusLabel(status) {
  if (status === "OPEN") return "Waiting for an advisor";
  if (status === "IN_REVIEW") return "Follow-up sent";
  if (status === "ANSWERED") return "Advisor replied";
  if (status === "CLOSED") return "Conversation closed";
  return status || "Open";
}

function formatShortDate(val) {
  if (!val) return "—";
  return String(val).slice(0, 16).replace("T", " ");
}

// 11. Harvest & Sales Ledger + Farm Summary (/farmer/ledger)
export async function renderFarmerLedger(container, user, pathname) {
  container.innerHTML = `${farmerSubnav(pathname)}${renderSkeleton(4)}`;
  try {
    const [summaryRes, cropsRes, harvestsRes, salesRes] = await Promise.all([
      apiRequest("/api/farm/summary"),
      apiRequest("/api/farm/crops").catch(() => ({ crops: [] })),
      apiRequest("/api/farm/harvests").catch(() => ({ harvests: [] })),
      apiRequest("/api/farm/sales").catch(() => ({ sales: [] })),
    ]);

    const crops = cropsRes.crops || [];
    const harvests = harvestsRes.harvests || [];
    const sales = salesRes.sales || [];
    const todayIso = new Date().toISOString().slice(0, 10);

    const cropOptionsHtml = crops.length
      ? crops
          .map(
            (c) =>
              `<option value="${c.id}" data-unit="${escapeHtml(c.quantity_unit || "Quintals")}">${escapeHtml(c.crop_name)}${c.variety ? ` (${escapeHtml(c.variety)})` : ""} — ${escapeHtml(c.plot_name || "")} (${escapeHtml(c.season || "")} ${escapeHtml(c.year || "")})</option>`
          )
          .join("")
      : "";

    const unitBreakdown = summaryRes.unit_breakdown || {};
    const unitKeys = Object.keys(unitBreakdown);
    const formatUnitField = (field) => {
      if (!unitKeys.length) return "0";
      if (!summaryRes.has_mixed_units) {
        const u = unitKeys[0];
        return `${unitBreakdown[u]?.[field] ?? 0} ${u}`;
      }
      return unitKeys.map((u) => `${unitBreakdown[u]?.[field] ?? 0} ${u}`).join(" + ");
    };

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <section class="farms-hero" data-hero-anim>
        <div class="farms-hero-copy">
          <span class="fj-step-tag">Farm Ledger &middot; Harvests &amp; Sales</span>
          <h1>Harvest &amp; Sales</h1>
          <p class="page-subtitle">Keep track of what you harvested, what you sold, and what is still in stock.</p>
          <div style="margin-top:0.85rem;">
            <a href="/farmer/farms" data-link class="btn btn-secondary btn-sm">Manage My Farms</a>
          </div>
        </div>
        <div class="farms-hero-media">
          <img src="/static/images/crop-harvest.jpg" alt="Harvested crops ready for grading and storage" />
          <div class="farms-hero-caption">HARVEST YIELD &amp; MARKET SALES</div>
        </div>
      </section>

      <section class="ledger-summary-grid" aria-label="Farm Summary">
        <div class="ledger-stat">
          <span>Registered Plots</span>
          <strong>${escapeHtml(summaryRes.total_plots ?? 0)}</strong>
        </div>
        <div class="ledger-stat">
          <span>Total Farm Area</span>
          <strong>${escapeHtml(summaryRes.total_area_acres ?? 0)} acres</strong>
        </div>
        <div class="ledger-stat">
          <span>Active Crops</span>
          <strong>${escapeHtml(summaryRes.active_crops_count ?? 0)}</strong>
        </div>
        <div class="ledger-stat">
          <span>Harvested</span>
          <strong>${escapeHtml(formatUnitField("harvested"))}</strong>
        </div>
        <div class="ledger-stat">
          <span>Sold</span>
          <strong>${escapeHtml(formatUnitField("sold"))}</strong>
        </div>
        <div class="ledger-stat">
          <span>Remaining Stock</span>
          <strong>${escapeHtml(formatUnitField("remaining"))}</strong>
        </div>
        <div class="ledger-stat">
          <span>Sales Revenue</span>
          <strong>&#8377;${Number(summaryRes.total_gross_revenue || 0).toLocaleString("en-IN")}</strong>
        </div>
      </section>

      ${
        !crops.length
          ? `<div class="panel" style="margin-bottom:1.25rem;">
              ${renderEmptyState({
                title: "Add a farm plot and crop first",
                message: "Before recording a harvest or sale, add a plot and crop season under My Farms.",
                actionHtml: `<a href="/farmer/farms" data-link class="btn btn-primary btn-sm">Go to My Farms</a>`,
              })}
            </div>`
          : `<div class="desk-grid" style="margin-bottom:1.25rem;">
              <section class="panel" aria-label="Record Harvest">
                <h2>Record a Harvest</h2>
                <form id="harvest-form" class="form-stack" style="margin-top:0.85rem;">
                  <div class="field">
                    <label for="hv-crop">Crop *</label>
                    <select id="hv-crop" class="input" required>${cropOptionsHtml}</select>
                  </div>
                  <div class="form-grid-2">
                    <div class="field">
                      <label for="hv-date">Harvest Date *</label>
                      <input id="hv-date" class="input" type="date" value="${todayIso}" required />
                    </div>
                    <div class="field">
                      <label for="hv-qty">Quantity *</label>
                      <input id="hv-qty" class="input" type="number" step="0.01" min="0.01" placeholder="e.g. 24" required />
                    </div>
                  </div>
                  <div class="form-grid-2">
                    <div class="field">
                      <label for="hv-unit">Unit</label>
                      <select id="hv-unit" class="input">
                        <option value="Quintals">Quintals</option>
                        <option value="Kg">Kg</option>
                        <option value="Tonnes">Tonnes</option>
                        <option value="Bags">Bags</option>
                      </select>
                    </div>
                    <div class="field">
                      <label for="hv-grade">Quality Grade</label>
                      <select id="hv-grade" class="input">
                        <option value="Grade A">Grade A</option>
                        <option value="Grade B">Grade B</option>
                        <option value="Grade C">Grade C</option>
                        <option value="Standard">Standard</option>
                      </select>
                    </div>
                  </div>
                  <div class="field">
                    <label for="hv-storage">Storage Place (Optional)</label>
                    <input id="hv-storage" class="input" placeholder="e.g. Home store, Village godown" />
                  </div>
                  <div class="field">
                    <label for="hv-notes">Notes (Optional)</label>
                    <input id="hv-notes" class="input" placeholder="Moisture or yield note" />
                  </div>
                  <button type="submit" class="btn btn-primary" id="hv-submit">Save Harvest</button>
                </form>
              </section>

              <section class="panel" aria-label="Record Sale">
                <h2>Record a Sale</h2>
                <form id="sale-form" class="form-stack" style="margin-top:0.85rem;">
                  <div class="field">
                    <label for="sl-crop">Crop *</label>
                    <select id="sl-crop" class="input" required>${cropOptionsHtml}</select>
                  </div>
                  <div class="form-grid-2">
                    <div class="field">
                      <label for="sl-date">Sale Date *</label>
                      <input id="sl-date" class="input" type="date" value="${todayIso}" required />
                    </div>
                    <div class="field">
                      <label for="sl-qty">Quantity Sold *</label>
                      <input id="sl-qty" class="input" type="number" step="0.01" min="0.01" placeholder="e.g. 10" required />
                    </div>
                  </div>
                  <div class="form-grid-2">
                    <div class="field">
                      <label for="sl-price">Price per Unit (&#8377;) *</label>
                      <input id="sl-price" class="input" type="number" step="0.01" min="0.01" placeholder="e.g. 2400" required />
                    </div>
                    <div class="field">
                      <label for="sl-status">Payment Status</label>
                      <select id="sl-status" class="input">
                        <option value="Received">Received</option>
                        <option value="Pending">Pending</option>
                        <option value="Partial">Partial</option>
                      </select>
                    </div>
                  </div>
                  <div class="field">
                    <label for="sl-buyer">Buyer or Market *</label>
                    <input id="sl-buyer" class="input" value="APMC Mandi" required />
                  </div>
                  <div class="field">
                    <label for="sl-notes">Notes (Optional)</label>
                    <input id="sl-notes" class="input" placeholder="Receipt or buyer note" />
                  </div>
                  <button type="submit" class="btn btn-primary" id="sl-submit">Save Sale</button>
                </form>
              </section>
            </div>`
      }

      <div class="desk-grid">
        <section class="panel" aria-label="Harvest History">
          <h2>Harvest History (${harvests.length})</h2>
          <div style="margin-top:0.85rem;">
            ${
              harvests.length
                ? `<div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr><th>Date</th><th>Crop</th><th>Quantity</th><th>Grade</th><th>Storage</th></tr>
                      </thead>
                      <tbody>
                        ${harvests
                          .map(
                            (h) => `
                          <tr>
                            <td class="mono">${escapeHtml(h.harvest_date || "—")}</td>
                            <td><strong>${escapeHtml(h.crop_name)}</strong>${h.variety ? `<br><span style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(h.variety)}</span>` : ""}</td>
                            <td>${escapeHtml(h.total_quantity)} ${escapeHtml(h.quantity_unit || "")}</td>
                            <td>${escapeHtml(h.quality_grade || "—")}</td>
                            <td>${escapeHtml(h.storage_location || "—")}</td>
                          </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>`
                : renderEmptyState({
                    title: "No harvests recorded yet",
                    message: "Use the form above after you harvest a crop.",
                  })
            }
          </div>
        </section>

        <section class="panel" aria-label="Past Sales">
          <h2>Past Sales (${sales.length})</h2>
          <div style="margin-top:0.85rem;">
            ${
              sales.length
                ? `<div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr><th>Date</th><th>Crop</th><th>Sold</th><th>Revenue</th><th>Buyer</th><th>Payment</th></tr>
                      </thead>
                      <tbody>
                        ${sales
                          .map(
                            (s) => `
                          <tr>
                            <td class="mono">${escapeHtml(s.sale_date || "—")}</td>
                            <td><strong>${escapeHtml(s.crop_name)}</strong></td>
                            <td>${escapeHtml(s.quantity_sold)} @ &#8377;${Number(s.price_per_unit || 0).toLocaleString("en-IN")}</td>
                            <td><strong>&#8377;${Number(s.gross_revenue || 0).toLocaleString("en-IN")}</strong></td>
                            <td>${escapeHtml(s.buyer_market || "—")}</td>
                            <td>${statusBadge(s.payment_status)}</td>
                          </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>`
                : renderEmptyState({
                    title: "No sales recorded yet",
                    message: "Record a sale after you harvest and sell your produce.",
                  })
            }
          </div>
        </section>
      </div>
    `;

    const hvCrop = container.querySelector("#hv-crop");
    const hvUnit = container.querySelector("#hv-unit");
    if (hvCrop && hvUnit) {
      const syncUnit = () => {
        const u = hvCrop.selectedOptions[0]?.dataset?.unit;
        if (u) hvUnit.value = u;
      };
      syncUnit();
      hvCrop.addEventListener("change", syncUnit);
    }

    container.querySelector("#harvest-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = container.querySelector("#hv-submit");
      if (btn) btn.disabled = true;
      try {
        await apiRequest("/api/farm/harvests", {
          method: "POST",
          body: JSON.stringify({
            crop_record_id: Number(container.querySelector("#hv-crop").value),
            harvest_date: container.querySelector("#hv-date").value,
            total_quantity: Number(container.querySelector("#hv-qty").value),
            quantity_unit: container.querySelector("#hv-unit").value,
            quality_grade: container.querySelector("#hv-grade").value,
            storage_location: container.querySelector("#hv-storage").value.trim(),
            notes: container.querySelector("#hv-notes").value.trim(),
          }),
        });
        showToast("Harvest recorded.");
        renderFarmerLedger(container, user, pathname);
      } catch (err) {
        showToast(err.message, "error");
        if (btn) btn.disabled = false;
      }
    });

    container.querySelector("#sale-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = container.querySelector("#sl-submit");
      if (btn) btn.disabled = true;
      try {
        const res = await apiRequest("/api/farm/sales", {
          method: "POST",
          body: JSON.stringify({
            crop_record_id: Number(container.querySelector("#sl-crop").value),
            sale_date: container.querySelector("#sl-date").value,
            quantity_sold: Number(container.querySelector("#sl-qty").value),
            price_per_unit: Number(container.querySelector("#sl-price").value),
            buyer_market: container.querySelector("#sl-buyer").value.trim(),
            payment_status: container.querySelector("#sl-status").value,
            notes: container.querySelector("#sl-notes").value.trim(),
          }),
        });
        showToast(`Sale recorded. Revenue: ₹${Number(res.gross_revenue || 0).toLocaleString("en-IN")} · Remaining stock: ${res.remaining_stock ?? 0}`);
        renderFarmerLedger(container, user, pathname);
      } catch (err) {
        showToast(err.message, "error");
        if (btn) btn.disabled = false;
      }
    });
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}

// 12. Farmer Agricultural Advisory (/farmer/advisory)
export async function renderFarmerAdvisory(container, user, { pathname, consultationId = null }) {
  container.innerHTML = `${farmerSubnav(pathname)}${renderSkeleton(4)}`;
  try {
    const [consRes, plotsRes, harvestsRes] = await Promise.all([
      apiRequest("/api/consultations"),
      apiRequest("/api/farm/plots").catch(() => ({ plots: [] })),
      apiRequest("/api/farm/harvests").catch(() => ({ harvests: [] })),
    ]);

    const consultations = consRes.consultations || [];
    const plots = plotsRes.plots || [];
    const harvests = harvestsRes.harvests || [];

    const selectedId = consultationId
      ? Number(consultationId)
      : consultations.length
      ? consultations[0].id
      : null;

    let detail = null;
    if (selectedId) {
      try {
        detail = await apiRequest(`/api/consultations/${selectedId}`);
      } catch {
        detail = null;
      }
    }

    const activeThread = detail?.consultation || null;
    const messages = detail?.messages || [];

    const harvestById = Object.fromEntries(harvests.map((h) => [String(h.id), h]));

    container.innerHTML = `
      ${farmerSubnav(pathname)}
      <section class="farms-hero" style="margin-bottom:1.25rem;">
        <div class="farms-hero-copy">
          <span class="fj-step-tag">${escapeHtml(t("advisory.tag"))}</span>
          <h1>${escapeHtml(t("advisory.title"))}</h1>
          <p class="page-subtitle">${escapeHtml(t("advisory.subtitle"))}</p>
        </div>
        <div class="farms-hero-media">
          <img src="/static/images/crop-harvest.jpg" alt="Healthy green crops in fertile farmland" />
          <div class="farms-hero-caption">${escapeHtml(t("advisory.tag"))}</div>
        </div>
      </section>

      <div class="desk-grid">
        <div style="display:flex;flex-direction:column;gap:1.25rem;">
          <section class="panel" aria-label="${escapeHtml(t("advisory.newQuestion"))}">
            <h2>${escapeHtml(t("advisory.newQuestion"))}</h2>
            ${
              harvests.length
                ? `<form id="cons-create-form" class="form-stack" style="margin-top:0.85rem;">
                    <div class="field">
                      <label for="cons-harvest">${escapeHtml(t("advisory.step1"))} *</label>
                      <select id="cons-harvest" class="input" required>
                        <option value="">${escapeHtml(t("advisory.chooseHarvest"))}</option>
                        ${harvests
                          .map(
                            (h) =>
                              `<option value="${h.id}">${escapeHtml(h.crop_name)} &middot; ${escapeHtml(h.harvest_date || "")} (${escapeHtml(h.total_quantity)} ${escapeHtml(h.quantity_unit || "")})</option>`
                          )
                          .join("")}
                      </select>
                      <div id="cons-harvest-preview" class="panel-muted" style="display:none;margin-top:0.5rem;font-size:0.85rem;"></div>
                    </div>

                    <div class="field">
                      <label for="cons-pasted-report">${escapeHtml(t("advisory.step2a"))}</label>
                      <textarea id="cons-pasted-report" class="input" rows="3" maxlength="5000" placeholder="${escapeHtml(t("advisory.pastedPlaceholder"))}"></textarea>
                      <span style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(t("advisory.pastedHelp"))}</span>
                    </div>

                    <div class="field">
                      <label for="cons-pdf-input">${escapeHtml(t("advisory.step2b"))}</label>
                      <input id="cons-pdf-input" type="file" accept="application/pdf,.pdf" class="input" style="padding:0.45rem;" />
                      <div id="cons-pdf-meta" style="display:none;margin-top:0.35rem;font-size:0.84rem;align-items:center;gap:0.6rem;flex-wrap:wrap;"></div>
                      <span style="font-size:0.8rem;color:var(--ink-muted);">${escapeHtml(t("advisory.uploadHelp"))}</span>
                    </div>

                    <div class="field">
                      <label for="cons-cat">${escapeHtml(t("advisory.step3"))}</label>
                      <select id="cons-cat" class="input">
                        ${ADVISORY_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="field">
                      <label for="cons-plot">${escapeHtml(t("advisory.relatedPlot"))}</label>
                      <select id="cons-plot" class="input">
                        <option value="">${escapeHtml(t("common.none"))}</option>
                        ${plots.map((p) => `<option value="${p.id}">${escapeHtml(p.plot_name)} (${escapeHtml(p.survey_number || "")})</option>`).join("")}
                      </select>
                    </div>
                    <div class="field">
                      <label for="cons-subj">${escapeHtml(t("advisory.subject"))} *</label>
                      <input id="cons-subj" class="input" maxlength="160" placeholder="${escapeHtml(t("advisory.subjectPlaceholder"))}" required />
                    </div>
                    <div class="field">
                      <label for="cons-q">${escapeHtml(t("advisory.question"))} *</label>
                      <textarea id="cons-q" class="input" rows="3" placeholder="${escapeHtml(t("advisory.questionPlaceholder"))}" required></textarea>
                    </div>
                    <button type="submit" class="btn btn-primary" id="cons-submit">${escapeHtml(t("advisory.sendBtn"))}</button>
                  </form>`
                : `<div style="margin-top:0.85rem;">
                    ${renderEmptyState({
                      title: t("advisory.recordFirstTitle"),
                      message: t("advisory.recordFirstMsg"),
                      actionHtml: `<a href="/farmer/ledger" data-link class="btn btn-primary btn-sm">${escapeHtml(t("advisory.goToLedger"))}</a>`,
                    })}
                  </div>`
            }
          </section>

          <section class="panel" aria-label="${escapeHtml(t("advisory.yourQuestions"))}">
            <h2>${escapeHtml(t("advisory.yourQuestions"))} (${consultations.length})</h2>
            <div class="list-stack" style="margin-top:0.85rem;">
              ${
                consultations.length
                  ? consultations
                      .map((c) => {
                        const isSelected = activeThread && Number(activeThread.id) === Number(c.id);
                        return `
                          <a href="/farmer/advisory/${c.id}" data-link class="list-row" style="text-decoration:none;color:inherit;${isSelected ? "border-color:var(--forest);border-width:1.5px;background:var(--forest-soft);" : ""}">
                            <div>
                              <strong>${escapeHtml(c.subject)}</strong>
                              <div style="font-size:0.84rem;color:var(--ink-muted);margin-top:0.15rem;">
                                ${c.crop_name ? `${escapeHtml(c.crop_name)} &middot; ` : ""}${escapeHtml(c.category)} &middot; ${escapeHtml(advisoryStatusLabel(c.status))}
                              </div>
                            </div>
                            ${statusBadge(c.status)}
                          </a>`;
                      })
                      .join("")
                  : renderEmptyState({
                      title: "No questions yet",
                      message: "Use the form above to ask an agricultural advisor for help.",
                    })
              }
            </div>
          </section>
        </div>

        <section class="panel" aria-label="Conversation">
          ${
            activeThread
              ? `<div class="card-header">
                  <div>
                    <span class="fj-step-tag">${escapeHtml(activeThread.category)}</span>
                    <h2 style="margin-top:0.2rem;">${escapeHtml(activeThread.subject)}</h2>
                    <p class="page-subtitle" style="margin-top:0.2rem;">
                      Status: <strong>${escapeHtml(advisoryStatusLabel(activeThread.status))}</strong>
                      ${activeThread.advisor_name ? ` &middot; Advisor: ${escapeHtml(activeThread.advisor_name)}` : ""}
                      ${activeThread.plot_name ? ` &middot; Plot: ${escapeHtml(activeThread.plot_name)}` : ""}
                    </p>
                  </div>
                  ${
                    activeThread.status !== "CLOSED"
                      ? `<button id="cons-close-btn" type="button" class="btn btn-secondary btn-sm">Mark as Resolved</button>`
                      : statusBadge("CLOSED")
                  }
                </div>

                ${
                  activeThread.crop_name || activeThread.pasted_report_text || activeThread.attachment_filename
                    ? `<div class="panel-muted" style="margin:0.75rem 0;display:flex;flex-direction:column;gap:0.6rem;">
                        ${
                          activeThread.crop_name
                            ? `<div style="font-size:0.86rem;">
                                <strong>Harvest Context:</strong> ${escapeHtml(activeThread.crop_name)}
                                ${activeThread.harvest_date ? ` &middot; ${escapeHtml(activeThread.harvest_date)}` : ""}
                                ${activeThread.harvest_quantity ? ` &middot; ${escapeHtml(activeThread.harvest_quantity)} ${escapeHtml(activeThread.harvest_unit || "")}` : ""}
                                ${activeThread.harvest_grade ? ` &middot; Grade ${escapeHtml(activeThread.harvest_grade)}` : ""}
                              </div>`
                            : ""
                        }
                        ${
                          activeThread.pasted_report_text
                            ? `<div style="font-size:0.85rem;border-top:1px solid var(--border-subtle);padding-top:0.5rem;">
                                <strong>Pasted Soil Report Results:</strong>
                                <div style="white-space:pre-wrap;margin-top:0.25rem;color:var(--ink-muted);">${escapeHtml(activeThread.pasted_report_text)}</div>
                              </div>`
                            : ""
                        }
                        ${
                          activeThread.attachment_filename
                            ? `<div style="font-size:0.85rem;border-top:1px solid var(--border-subtle);padding-top:0.5rem;display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
                                <span><strong>Uploaded PDF:</strong> ${escapeHtml(activeThread.attachment_filename)}</span>
                                <span class="action-row">
                                  <a href="/api/consultations/${activeThread.id}/attachment" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Preview PDF</a>
                                  <a href="/api/consultations/${activeThread.id}/attachment?download=1" class="btn btn-secondary btn-sm">Download</a>
                                </span>
                              </div>`
                            : ""
                        }
                      </div>`
                    : ""
                }

                <div class="advisory-thread">
                  ${messages
                    .map((m) => {
                      const isAdvisor = m.sender_role === "advisor" || m.sender_role === "admin";
                      return `
                        <article class="advisory-msg ${isAdvisor ? "advisory-msg--advisor" : "advisory-msg--farmer"}">
                          <div class="advisory-msg-head">
                            <strong>${escapeHtml(m.sender_name || (isAdvisor ? "Advisor" : "You"))} (${isAdvisor ? "Advisor" : "Farmer"})</strong>
                            <span class="mono">${escapeHtml(formatShortDate(m.created_at))}</span>
                          </div>
                          <p>${escapeHtml(m.message_text)}</p>
                        </article>`;
                    })
                    .join("")}
                </div>

                ${
                  activeThread.status === "CLOSED"
                    ? `<div class="advisory-closed-note">This conversation is closed. Start a new question on the left if you need more help.</div>`
                    : `<form id="cons-reply-form" class="form-stack" style="margin-top:1rem;">
                        <div class="field">
                          <label for="cons-reply-text">Send a follow-up</label>
                          <textarea id="cons-reply-text" class="input" rows="3" placeholder="Add more details or ask a follow-up question..." required></textarea>
                        </div>
                        <button type="submit" class="btn btn-primary" id="cons-reply-btn">Send Reply</button>
                      </form>`
                }`
              : renderEmptyState({
                  title: "Select a question to read",
                  message: "Choose one of your questions on the left, or send a new question to an advisor.",
                })
          }
        </section>
      </div>
    `;

    const harvestSel = container.querySelector("#cons-harvest");
    const harvestPreview = container.querySelector("#cons-harvest-preview");
    harvestSel?.addEventListener("change", () => {
      const h = harvestById[harvestSel.value];
      if (!h || !harvestPreview) {
        if (harvestPreview) harvestPreview.style.display = "none";
        return;
      }
      harvestPreview.style.display = "block";
      harvestPreview.innerHTML = `
        <strong>${escapeHtml(h.crop_name)}</strong>${h.variety ? ` (${escapeHtml(h.variety)})` : ""} &middot;
        Harvested ${escapeHtml(h.harvest_date || "—")} &middot;
        ${escapeHtml(h.total_quantity)} ${escapeHtml(h.quantity_unit || "")}
        ${h.quality_grade ? ` &middot; Grade ${escapeHtml(h.quality_grade)}` : ""}
      `;
    });

    const pdfInput = container.querySelector("#cons-pdf-input");
    const pdfMeta = container.querySelector("#cons-pdf-meta");
    if (pdfMeta) pdfMeta.style.display = "none";
    const renderPdfMeta = () => {
      if (!pdfMeta) return;
      const f = pdfInput?.files?.[0];
      if (!f) {
        pdfMeta.style.display = "none";
        pdfMeta.innerHTML = "";
        return;
      }
      if (!f.name.toLowerCase().endsWith(".pdf")) {
        showToast("Only PDF files (.pdf) are accepted.", "error");
        pdfInput.value = "";
        pdfMeta.style.display = "none";
        pdfMeta.innerHTML = "";
        return;
      }
      if (f.size > 10 * 1024 * 1024) {
        showToast("PDF file must be 10 MB or smaller.", "error");
        pdfInput.value = "";
        pdfMeta.style.display = "none";
        pdfMeta.innerHTML = "";
        return;
      }
      const kb = f.size >= 1024 * 1024 ? `${(f.size / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`;
      pdfMeta.style.display = "flex";
      pdfMeta.innerHTML = `<span>Selected: <strong>${escapeHtml(f.name)}</strong> (${kb})</span><button type="button" id="cons-pdf-remove" class="btn btn-secondary btn-sm">Remove</button>`;
      pdfMeta.querySelector("#cons-pdf-remove")?.addEventListener("click", () => {
        if (pdfInput) pdfInput.value = "";
        renderPdfMeta();
      });
    };
    pdfInput?.addEventListener("change", renderPdfMeta);

    container.querySelector("#cons-create-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const harvestVal = container.querySelector("#cons-harvest")?.value;
      if (!harvestVal) {
        showToast("Please select a harvest before sending your question.", "error");
        return;
      }
      const btn = container.querySelector("#cons-submit");
      if (btn) btn.disabled = true;
      try {
        const plotVal = container.querySelector("#cons-plot").value;
        const pastedVal = container.querySelector("#cons-pasted-report")?.value.trim() || "";
        const fileObj = pdfInput?.files?.[0] || null;
        let res;
        if (fileObj) {
          const fd = new FormData();
          fd.append("harvest_id", String(Number(harvestVal)));
          fd.append("category", container.querySelector("#cons-cat").value);
          fd.append("subject", container.querySelector("#cons-subj").value.trim());
          fd.append("question_text", container.querySelector("#cons-q").value.trim());
          if (pastedVal) fd.append("pasted_report_text", pastedVal);
          if (plotVal) fd.append("plot_id", String(Number(plotVal)));
          fd.append("file", fileObj);
          res = await apiRequest("/api/consultations", { method: "POST", body: fd });
        } else {
          res = await apiRequest("/api/consultations", {
            method: "POST",
            body: JSON.stringify({
              harvest_id: Number(harvestVal),
              category: container.querySelector("#cons-cat").value,
              subject: container.querySelector("#cons-subj").value.trim(),
              question_text: container.querySelector("#cons-q").value.trim(),
              pasted_report_text: pastedVal,
              plot_id: plotVal ? Number(plotVal) : null,
            }),
          });
        }
        showToast("Question sent to an advisor.");
        renderFarmerAdvisory(container, user, {
          pathname: `/farmer/advisory/${res.consultation_id}`,
          consultationId: res.consultation_id,
        });
      } catch (err) {
        showToast(err.message, "error");
        if (btn) btn.disabled = false;
      }
    });

    container.querySelector("#cons-reply-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeThread) return;
      const btn = container.querySelector("#cons-reply-btn");
      if (btn) btn.disabled = true;
      try {
        await apiRequest(`/api/consultations/${activeThread.id}/messages`, {
          method: "POST",
          body: JSON.stringify({
            message_text: container.querySelector("#cons-reply-text").value.trim(),
          }),
        });
        showToast("Follow-up sent.");
        renderFarmerAdvisory(container, user, { pathname, consultationId: activeThread.id });
      } catch (err) {
        showToast(err.message, "error");
        if (btn) btn.disabled = false;
      }
    });

    container.querySelector("#cons-close-btn")?.addEventListener("click", async () => {
      if (!activeThread) return;
      const { confirmed } = await confirmAction({
        title: "Mark Conversation as Resolved",
        message: "Once closed, you cannot send more messages in this thread.",
        confirmLabel: "Mark Resolved",
      });
      if (!confirmed) return;
      try {
        await apiRequest(`/api/consultations/${activeThread.id}/close`, { method: "POST", body: JSON.stringify({}) });
        showToast("Conversation closed.");
        renderFarmerAdvisory(container, user, { pathname, consultationId: activeThread.id });
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  } catch (err) {
    container.innerHTML = `${farmerSubnav(pathname)}${renderAlert(err.message)}`;
  }
}
