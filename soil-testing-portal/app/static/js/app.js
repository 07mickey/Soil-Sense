import { apiRequest, clearCsrfToken, ensureCsrfToken } from "./api.js";
import { cleanupMotion } from "./motion.js";
import { applyDocumentLanguage, getLanguage, initLanguage, renderLanguageSelector, setLanguage, t } from "./i18n/index.js";
import { escapeHtml, showToast, statusBadge } from "./ui.js";
import { renderClaimPage, renderHomePage, renderLoginPage, renderRegisterPage } from "./pages/public.js";
import {
  renderFarmerAdvisory,
  renderFarmerDashboard,
  renderFarmerFarmForm,
  renderFarmerFarms,
  renderFarmerLedger,
  renderFarmerPlotDetail,
  renderFarmerProfile,
  renderFarmerReportDetail,
  renderFarmerReports,
  renderFarmerRequestConfirmation,
  renderFarmerRequestDetail,
  renderFarmerRequestNew,
  renderFarmerRequests,
} from "./pages/farmer.js";
import { renderLabWorkspace } from "./pages/lab.js";
import { renderFieldWorkerWorkspace } from "./pages/field_worker.js";
import { renderAdminPortal } from "./pages/admin.js";
import { renderOperatorPortal } from "./pages/operator.js";
import { renderAdvisorPortal } from "./pages/advisor.js";

const ROLE_HOME = {
  farmer: "/farmer",
  admin: "/admin",
  operator: "/operator",
  field_worker: "/field-worker",
  lab_staff: "/lab",
  advisor: "/advisor",
};

const state = { user: null };

function navigate(path) {
  window.history.pushState({}, "", path);
  renderRoute();
}

function renderShell(pathname) {
  const user = state.user;
  const home = user ? ROLE_HOME[user.role] || "/" : "/";
  const roleNav = user
    ? `<a href="${home}" data-link class="nav-link ${pathname.startsWith(home) ? "active" : ""}">${escapeHtml(t("nav.workspace"))}</a>`
    : `<a href="/#how-it-works" class="nav-link">${escapeHtml(t("nav.howItWorks"))}</a>
       <a href="/#service-info" class="nav-link">${escapeHtml(t("nav.serviceInfo"))}</a>`;

  const isPublicHome = pathname === "/";
  const authHtml = user
    ? `<span class="topbar-user-name">${escapeHtml(user.name)}</span>
       ${statusBadge(user.role)}
       <button id="logout-btn" class="btn btn-secondary btn-sm" type="button">${escapeHtml(t("nav.logout"))}</button>`
    : isPublicHome
    ? `<a href="/login" data-link class="sy-nav-login">${escapeHtml(t("nav.login"))}</a>`
    : `<a href="/login" data-link class="btn btn-secondary btn-sm">${escapeHtml(t("nav.login"))}</a>
       <a href="/register" data-link class="btn btn-primary btn-sm">${escapeHtml(t("nav.getStarted"))}</a>`;

  return `
    <div class="app-shell ${isPublicHome ? "app-shell--public-home" : ""}">
      <a href="#page-root" class="skip-link">${escapeHtml(t("app.skipToMain"))}</a>
      <header class="topbar ${isPublicHome ? "topbar--public" : ""}">
        <div class="topbar-inner">
          <a href="/" data-link class="brand">
            <img src="/static/images/soil-sense-mark.png" alt="${escapeHtml(t("app.brand"))}" class="brand-logo-img" width="34" height="34" />
            <span>${escapeHtml(t("app.brand"))}</span>
          </a>
          <nav class="nav-links" aria-label="${escapeHtml(t("nav.primaryLabel"))}">
            <a href="/" data-link class="nav-link ${pathname === "/" ? "active" : ""}">${escapeHtml(t("nav.home"))}</a>
            ${roleNav}
          </nav>
          <div class="topbar-actions">
            ${renderLanguageSelector({ compact: true })}
            <div class="action-row">${authHtml}</div>
          </div>
        </div>
      </header>
      <main id="page-root" class="main-container" tabindex="-1"></main>
      <footer class="site-footer">
        <div class="footer-inner">
          <span style="display:inline-flex;align-items:center;gap:0.5rem;">
            <img src="/static/images/soil-sense-mark.png" alt="" class="footer-brand-logo" width="22" height="22" aria-hidden="true" />
            ${escapeHtml(isPublicHome ? t("app.footerHome") : t("app.footerMeta"))}
          </span>
          <span>${renderLanguageSelector({ compact: true })}</span>
        </div>
      </footer>
    </div>
  `;
}

async function handleLanguageSelection(lang) {
  if (!lang || lang === getLanguage()) return;
  setLanguage(lang, { emit: true });
  if (state.user) {
    state.user.preferred_language = lang;
    try {
      await apiRequest("/api/auth/language", {
        method: "PUT",
        body: JSON.stringify({ preferred_language: lang }),
      });
      showToast(t("lang.saved"));
    } catch {
      showToast(t("lang.saveError"), "error");
    }
  } else {
    showToast(t("lang.saved"));
  }
}

async function renderRoute() {
  cleanupMotion();
  const appEl = document.getElementById("app");
  if (!appEl) return;
  const pathname = window.location.pathname || "/";

  appEl.innerHTML = renderShell(pathname);
  const logoutBtn = appEl.querySelector("#logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      try {
        await apiRequest("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
      } catch {
        // Ignore logout errors
      }
      state.user = null;
      clearCsrfToken();
      showToast(t("nav.signedOut"));
      navigate("/login");
    });
  }

  const root = appEl.querySelector("#page-root");

  if (pathname === "/") {
    renderHomePage(root, state.user);
    return;
  }
  if (pathname === "/login") {
    renderLoginPage(root, {
      onLogin: (user) => {
        state.user = user;
        initLanguage(user);
        navigate(ROLE_HOME[user.role] || "/");
      },
    });
    return;
  }
  if (pathname === "/register") {
    renderRegisterPage(root, { navigate });
    return;
  }
  if (pathname === "/claim") {
    renderClaimPage(root, { navigate });
    return;
  }

  if (!state.user) {
    navigate("/login");
    return;
  }

  const role = state.user.role;

  // Farmer 10-page experience
  if (pathname.startsWith("/farmer")) {
    if (role !== "farmer") {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.farmerOnly"))}</p></div>`;
      return;
    }
    if (pathname === "/farmer") return renderFarmerDashboard(root, state.user, pathname);
    if (pathname === "/farmer/farms") return renderFarmerFarms(root, pathname);
    if (pathname === "/farmer/farms/new") return renderFarmerFarmForm(root, { navigate, pathname });
    const plotDetailMatch = pathname.match(/^\/farmer\/farms\/(\d+)$/);
    if (plotDetailMatch) return renderFarmerPlotDetail(root, { plotId: plotDetailMatch[1], navigate, pathname });
    const editFarmMatch = pathname.match(/^\/farmer\/farms\/(\d+)\/edit$/);
    if (editFarmMatch) return renderFarmerFarmForm(root, { plotId: editFarmMatch[1], navigate, pathname });
    if (pathname === "/farmer/requests/new") return renderFarmerRequestNew(root, state.user, { navigate, pathname });
    const confMatch = pathname.match(/^\/farmer\/requests\/(\d+)\/confirmation$/);
    if (confMatch) return renderFarmerRequestConfirmation(root, { apptId: confMatch[1], pathname });
    if (pathname === "/farmer/requests") return renderFarmerRequests(root, pathname);
    const reqDetailMatch = pathname.match(/^\/farmer\/requests\/(\d+)$/);
    if (reqDetailMatch) return renderFarmerRequestDetail(root, { apptId: reqDetailMatch[1], pathname });
    if (pathname === "/farmer/reports") return renderFarmerReports(root, pathname);
    const repDetailMatch = pathname.match(/^\/farmer\/reports\/(\d+)$/);
    if (repDetailMatch) return renderFarmerReportDetail(root, { apptId: repDetailMatch[1], pathname });
    if (pathname === "/farmer/ledger") return renderFarmerLedger(root, state.user, pathname);
    if (pathname === "/farmer/advisory") return renderFarmerAdvisory(root, state.user, { pathname });
    const advDetailMatch = pathname.match(/^\/farmer\/advisory\/(\d+)$/);
    if (advDetailMatch) return renderFarmerAdvisory(root, state.user, { pathname, consultationId: advDetailMatch[1] });
    if (pathname === "/farmer/profile") return renderFarmerProfile(root, state.user, pathname);
  }

  // Field Worker Dedicated Workspace
  if (pathname === "/field-worker") {
    if (role !== "field_worker") {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.fieldWorkerOnly"))}</p></div>`;
      return;
    }
    return renderFieldWorkerWorkspace(root, state.user);
  }

  // Laboratory Operations Workspace
  if (pathname === "/lab") {
    if (role !== "lab_staff") {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.labOnly"))}</p></div>`;
      return;
    }
    return renderLabWorkspace(root, state.user);
  }

  // Admin Management Workspace
  if (pathname === "/admin") {
    if (role !== "admin") {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.adminOnly"))}</p></div>`;
      return;
    }
    return renderAdminPortal(root, state.user);
  }

  // Operator & Advisor Workspaces
  if (pathname === "/operator") {
    if (!["operator", "admin"].includes(role)) {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.operatorOnly"))}</p></div>`;
      return;
    }
    return renderOperatorPortal(root, state.user);
  }

  if (pathname === "/advisor") {
    if (!["advisor", "admin"].includes(role)) {
      root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.denied"))}</h1><p class="page-subtitle">${escapeHtml(t("access.advisorOnly"))}</p></div>`;
      return;
    }
    return renderAdvisorPortal(root, state.user);
  }

  root.innerHTML = `<div class="panel"><h1>${escapeHtml(t("access.notFoundTitle"))}</h1><p class="page-subtitle">${escapeHtml(t("access.notFoundBody"))}</p><a href="/" data-link class="btn btn-primary" style="margin-top:1rem;">${escapeHtml(t("nav.goHome"))}</a></div>`;
}

async function bootstrap() {
  document.addEventListener("click", (e) => {
    const langBtn = e.target.closest("[data-lang-select]");
    if (langBtn) {
      e.preventDefault();
      handleLanguageSelection(langBtn.getAttribute("data-lang-select"));
      return;
    }

    const link = e.target.closest("a[data-link]");
    if (!link) return;
    const href = link.getAttribute("href");
    if (!href || href.startsWith("http")) return;
    e.preventDefault();
    navigate(href);
  });

  window.addEventListener("soilsense:langchange", () => {
    applyDocumentLanguage();
    renderRoute();
  });

  window.addEventListener("popstate", renderRoute);

  try {
    await ensureCsrfToken();
    const me = await apiRequest("/api/auth/me");
    state.user = me.user || null;
  } catch {
    state.user = null;
  }

  initLanguage(state.user);
  await renderRoute();
}

bootstrap();
