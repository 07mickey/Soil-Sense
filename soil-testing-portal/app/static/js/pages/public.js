import { apiRequest } from "../api.js";
import { getLanguage, renderLanguageSelector, t } from "../i18n/index.js";
import { animateHeroEntrance } from "../motion.js";
import { escapeHtml, renderAlert, showToast } from "../ui.js";

const ROLE_HOME = {
  farmer: "/farmer",
  admin: "/admin",
  operator: "/operator",
  field_worker: "/lab",
  lab_staff: "/lab",
  advisor: "/advisor",
};

/**
 * Verified synthetic demo accounts from scripts/seed_demo_accounts.py.
 * Displayed on /login ONLY when Flask renders body[data-demo-mode="true"].
 */
const DEMO_ACCOUNTS = [
  { key: "farmer", roleLabel: "Farmer", name: "Demo Farmer Mallikarjuna", phone: "+919999000001", password: "DemoUser@2026!" },
  { key: "field_worker", roleLabel: "Field Worker", name: "Demo Field Technician Ravi Kumar", phone: "+919999000004", password: "DemoUser@2026!" },
  { key: "lab_staff", roleLabel: "Lab Staff", name: "Demo Lab Analyst Dr. Anita", phone: "+919999000005", password: "DemoUser@2026!" },
  { key: "admin", roleLabel: "Admin", name: "Demo Administrator Lead", phone: "+919999000008", password: "DemoUser@2026!" },
  { key: "operator", roleLabel: "Operator", name: "Demo Call-Center Operator Pooja", phone: "+919999000003", password: "DemoUser@2026!" },
  { key: "advisor", roleLabel: "Advisor", name: "Demo Agronomist Dr. Hegde", phone: "+919999000007", password: "DemoUser@2026!" },
];

export function renderHomePage(container, user) {
  const primaryHref = user
    ? user.role === "farmer"
      ? "/farmer/requests/new"
      : ROLE_HOME[user.role] || "/farmer"
    : "/register";
  const primaryLabel = t("home.heroPrimaryCta");
  const leadWords = t("home.heroLead")
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => `<span class="sy-word" style="--w:${idx}">${escapeHtml(word)}</span>`)
    .join(" ");

  container.innerHTML = `
    <section class="sy-hero">
      <div class="sy-hero-head">
        <h1 class="sy-title">${escapeHtml(t("home.heroTitle"))}</h1>
      </div>

      <div class="sy-tree-wrap">
        <img
          class="sy-tree-img sy-tree-mono"
          src="/static/images/hero-botanical-tree.webp?v=orchard"
          alt=""
          aria-hidden="true"
          width="1344"
          height="756"
          loading="eager"
          decoding="async"
        />
        <img
          class="sy-tree-img sy-tree-color"
          src="/static/images/hero-botanical-tree.webp?v=orchard"
          alt="${escapeHtml(t("home.heroVisualNote"))}"
          width="1344"
          height="756"
          loading="eager"
          decoding="async"
        />
      </div>

      <div class="sy-stage-body">
        <p class="sy-support">${escapeHtml(t("home.heroEyebrow"))}</p>
        <p class="sy-lead">${leadWords}</p>
        <div class="sy-actions">
          <a href="${primaryHref}" data-link class="sy-btn sy-btn-primary">${escapeHtml(primaryLabel)}</a>
          <a href="#how-it-works" class="sy-btn sy-btn-secondary">${escapeHtml(t("home.heroExploreCta"))}</a>
        </div>
      </div>
    </section>

    <section id="how-it-works" class="fj-section journey-section">
      <div class="fj-section-header journey-head">
        <span class="fj-step-tag">${escapeHtml(t("home.howTag"))}</span>
        <h2>${escapeHtml(t("home.howTitle"))}</h2>
        <p class="page-subtitle">${escapeHtml(t("home.howSubtitle"))}</p>
      </div>

      <div class="journey-stages" role="list">
        <article class="journey-stage" role="listitem" data-process-stage>
          <div class="journey-media journey-media--farm">
            <img
              src="/static/images/farmland-rows.jpg"
              alt="Lush green crop rows across rich red-brown Indian farmland"
              loading="lazy"
            />
          </div>
          <div class="journey-copy">
            <span class="journey-num">${escapeHtml(t("home.stage1Num"))}</span>
            <h3>${escapeHtml(t("home.stage1Title"))}</h3>
            <p>${escapeHtml(t("home.stage1Desc"))}</p>
          </div>
        </article>

        <article class="journey-stage" role="listitem" data-process-stage>
          <div class="journey-media journey-media--sample">
            <img
              src="/static/images/soil-sample.jpg"
              alt="Technician collecting and sealing a composite agricultural soil sample"
              loading="lazy"
            />
          </div>
          <div class="journey-copy">
            <span class="journey-num">${escapeHtml(t("home.stage2Num"))}</span>
            <h3>${escapeHtml(t("home.stage2Title"))}</h3>
            <p>${escapeHtml(t("home.stage2Desc"))}</p>
          </div>
        </article>

        <article class="journey-stage" role="listitem" data-process-stage>
          <div class="journey-media journey-media--report">
            <img
              src="/static/images/soil-report-guidance.jpg"
              alt="Indian farmer hands holding a printed soil health report beside healthy green crops"
              loading="lazy"
            />
          </div>
          <div class="journey-copy">
            <span class="journey-num">${escapeHtml(t("home.stage3Num"))}</span>
            <h3>${escapeHtml(t("home.stage3Title"))}</h3>
            <p>${escapeHtml(t("home.stage3Desc"))}</p>
          </div>
        </article>
      </div>
    </section>

    <section id="service-info" class="fj-section service-info-section">
      <div class="fj-section-header">
        <span class="fj-step-tag">${escapeHtml(t("home.serviceTag"))}</span>
        <h2>${escapeHtml(t("home.serviceTitle"))}</h2>
      </div>
      <div class="service-info-grid">
        <div class="service-info-copy">
          <ul class="service-info-list">
            <li><strong>${escapeHtml(t("home.serviceItem1Label"))}</strong> ${escapeHtml(t("home.serviceItem1Body"))}</li>
            <li><strong>${escapeHtml(t("home.serviceItem2Label"))}</strong> ${escapeHtml(t("home.serviceItem2Body"))}</li>
            <li><strong>${escapeHtml(t("home.serviceItem3Label"))}</strong> ${escapeHtml(t("home.serviceItem3Body"))}</li>
            <li><strong>${escapeHtml(t("home.serviceItem4Label"))}</strong> ${escapeHtml(t("home.serviceItem4Body"))}</li>
          </ul>
        </div>
        <figure class="service-info-media">
          <img
            src="/static/images/lab-bench-modern.jpg"
            alt="Clean agricultural soil testing laboratory bench with sample jars and glassware"
            loading="lazy"
          />
          <figcaption>${escapeHtml(t("home.serviceCaption"))}</figcaption>
        </figure>
      </div>
    </section>

    <section class="fj-section fj-closing-section">
      <div class="fj-closing">
        <div class="fj-closing-copy">
          <h2>${escapeHtml(t("home.closingTitle"))}</h2>
          <p>${escapeHtml(t("home.closingBody"))}</p>
          <div class="action-row">
            <a href="${primaryHref}" data-link class="btn btn-closing-primary">${escapeHtml(user ? t("home.openWorkspace") : t("home.closingPrimaryCta"))}</a>
            ${user ? "" : `<a href="/login" data-link class="btn btn-closing-secondary">${escapeHtml(t("home.closingSecondaryCta"))}</a>`}
          </div>
        </div>
        <div class="closing-media">
          <img
            src="/static/images/crop-harvest.jpg"
            alt="Healthy green crops growing in dark mineral-rich soil"
            loading="lazy"
          />
        </div>
      </div>
    </section>
  `;

  animateHeroEntrance(container);
}

export function renderLoginPage(container, { onLogin }) {
  const demoMode = document.body.dataset.demoMode === "true";
  let selectedDemo = DEMO_ACCOUNTS[0];

  container.innerHTML = `
    <div class="login-split">
      <section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;">
          <img src="/static/images/soil-sense-logo.png" alt="${escapeHtml(t("app.brand"))}" class="auth-brand-logo" />
          ${renderLanguageSelector({ compact: true })}
        </div>
        <h1>${escapeHtml(t("auth.welcomeBack"))}</h1>
        <p class="page-subtitle">${escapeHtml(t("auth.loginSubtitle"))}</p>
        <div id="login-err" style="margin-top:0.65rem;"></div>
        <form id="login-form" class="form-stack" style="margin-top:0.85rem;">
          <div class="field">
            <label for="login-phone">${escapeHtml(t("auth.phoneLabel"))}</label>
            <input id="login-phone" class="input" type="tel" placeholder="${escapeHtml(t("auth.phonePlaceholder"))}" required autocomplete="username" />
          </div>
          <div class="field">
            <label for="login-pass">${escapeHtml(t("auth.passwordLabel"))}</label>
            <div class="password-wrap">
              <input id="login-pass" class="input" type="password" placeholder="${escapeHtml(t("auth.passwordPlaceholder"))}" required autocomplete="current-password" />
              <button type="button" id="toggle-pass" class="password-toggle" aria-label="${escapeHtml(t("auth.showPassword"))}">${escapeHtml(t("auth.showPassword"))}</button>
            </div>
          </div>
          <button id="login-btn" type="submit" class="btn btn-primary">${escapeHtml(t("auth.signInBtn"))}</button>
        </form>

        <div class="action-row" style="margin-top:0.9rem;font-size:0.875rem;">
          <a href="/register" data-link>${escapeHtml(t("auth.newFarmer"))} ${escapeHtml(t("auth.createAccount"))}</a>
          <span>&middot;</span>
          <a href="/claim" data-link>${escapeHtml(t("auth.activateAccount"))}</a>
        </div>

        ${
          demoMode
            ? `<div class="demo-box" id="demo-accounts-box">
                <h2 style="font-size:1.05rem;">${escapeHtml(t("auth.demoTitle"))}</h2>
                <p style="font-size:0.84rem;color:var(--ink-muted);margin-top:0.2rem;">
                  ${escapeHtml(t("auth.demoSubtitle"))}
                </p>
                <div class="demo-tabs" role="tablist" aria-label="${escapeHtml(t("auth.demoTitle"))}">
                  ${DEMO_ACCOUNTS.map(
                    (d, idx) => `<button type="button" class="demo-tab ${idx === 0 ? "active" : ""}" data-demo-key="${d.key}">${escapeHtml(t("role." + d.key))}</button>`
                  ).join("")}
                </div>
                <div id="demo-account-detail" class="demo-card"></div>
              </div>`
            : ""
        }
      </section>

      <aside class="login-visual">
        <img src="/static/images/crop-harvest.jpg" alt="Healthy green crops growing in dark mineral-rich soil" />
        <div class="login-visual-body">
          <span class="fj-eyebrow" style="color:#E7C77A;border-color:#E7C77A;">${escapeHtml(t("app.brand"))}</span>
          <h2>${escapeHtml(t("auth.loginVisualTitle"))}</h2>
          <p>${escapeHtml(t("auth.loginVisualBody"))}</p>
        </div>
      </aside>
    </div>
  `;

  const passInput = container.querySelector("#login-pass");
  const toggleBtn = container.querySelector("#toggle-pass");
  toggleBtn?.addEventListener("click", () => {
    const show = passInput.type === "password";
    passInput.type = show ? "text" : "password";
    toggleBtn.textContent = show ? t("auth.hidePassword") : t("auth.showPassword");
    toggleBtn.setAttribute("aria-label", show ? t("auth.hidePassword") : t("auth.showPassword"));
  });

  if (demoMode) {
    const detailEl = container.querySelector("#demo-account-detail");
    const renderSelectedDemo = () => {
      const roleLabel = t("role." + selectedDemo.key);
      detailEl.innerHTML = `
        <div>
          <div><strong>${escapeHtml(roleLabel)}</strong> &middot; ${escapeHtml(selectedDemo.name)}</div>
          <div class="mono" style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.2rem;">
            ${escapeHtml(t("auth.phoneLabel"))}: ${escapeHtml(selectedDemo.phone)} &middot; ${escapeHtml(t("auth.passwordLabel"))}: ${escapeHtml(selectedDemo.password)}
          </div>
        </div>
        <button type="button" id="use-demo-btn" class="btn btn-secondary btn-sm">${escapeHtml(t("auth.useCredentials"))}</button>
      `;
      detailEl.querySelector("#use-demo-btn").addEventListener("click", () => {
        container.querySelector("#login-phone").value = selectedDemo.phone;
        passInput.value = selectedDemo.password;
        showToast(t("auth.demoFilled", { role: roleLabel }));
      });
    };
    renderSelectedDemo();
    container.querySelectorAll(".demo-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        container.querySelectorAll(".demo-tab").forEach((el) => el.classList.remove("active"));
        tab.classList.add("active");
        selectedDemo = DEMO_ACCOUNTS.find((d) => d.key === tab.dataset.demoKey) || DEMO_ACCOUNTS[0];
        renderSelectedDemo();
      });
    });
  }

  const form = container.querySelector("#login-form");
  const errBox = container.querySelector("#login-err");
  const btn = container.querySelector("#login-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.innerHTML = "";
    btn.disabled = true;
    btn.textContent = t("auth.signingIn");
    try {
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          phone: container.querySelector("#login-phone").value.trim(),
          password: passInput.value,
        }),
      });
      showToast(t("auth.signedInAs", { name: data.user.name }));
      onLogin(data.user);
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message || t("auth.loginFailed"));
      btn.disabled = false;
      btn.textContent = t("auth.signInBtn");
    }
  });
}

export function renderRegisterPage(container, { navigate }) {
  container.innerHTML = `
    <div class="login-split">
      <section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;">
          <img src="/static/images/soil-sense-logo.png" alt="${escapeHtml(t("app.brand"))}" class="auth-brand-logo" />
          ${renderLanguageSelector({ compact: true })}
        </div>
        <h1>${escapeHtml(t("auth.registerTitle"))}</h1>
        <p class="page-subtitle">${escapeHtml(t("auth.registerSubtitle"))}</p>
        <div id="reg-err" style="margin-top:0.65rem;"></div>
        <form id="reg-form" class="form-stack" style="margin-top:0.85rem;">
          <div class="field">
            <label for="reg-name">${escapeHtml(t("auth.fullNameLabel"))} *</label>
            <input id="reg-name" class="input" type="text" placeholder="${escapeHtml(t("auth.fullNamePlaceholder"))}" required autocomplete="name" />
          </div>
          <div class="field">
            <label for="reg-phone">${escapeHtml(t("auth.phoneLabel"))} *</label>
            <input id="reg-phone" class="input" type="tel" placeholder="${escapeHtml(t("auth.phonePlaceholder"))}" required autocomplete="tel" />
          </div>
          <div class="field">
            <label for="reg-pass">${escapeHtml(t("auth.passwordLabel"))} (${escapeHtml(t("auth.passwordMinHelp"))}) *</label>
            <div class="password-wrap">
              <input id="reg-pass" class="input" type="password" minlength="8" required autocomplete="new-password" />
              <button type="button" id="toggle-reg-pass" class="password-toggle" aria-label="${escapeHtml(t("auth.showPassword"))}">${escapeHtml(t("auth.showPassword"))}</button>
            </div>
          </div>
          <div class="field">
            <label for="reg-confirm">${escapeHtml(t("auth.confirmPasswordLabel"))} *</label>
            <input id="reg-confirm" class="input" type="password" required autocomplete="new-password" />
          </div>
          <button id="reg-btn" type="submit" class="btn btn-primary">${escapeHtml(t("auth.registerBtn"))}</button>
        </form>
        <div class="action-row" style="margin-top:0.9rem;font-size:0.875rem;">
          <span>${escapeHtml(t("auth.alreadyRegistered"))} <a href="/login" data-link>${escapeHtml(t("auth.signInBtn"))}</a></span>
          <span>&middot;</span>
          <a href="/claim" data-link>${escapeHtml(t("auth.activateAccount"))}</a>
        </div>
      </section>

      <aside class="login-visual">
        <img src="/static/images/hero-field.jpg" alt="Cultivated agricultural field rows in rich soil" />
        <div class="login-visual-body">
          <span class="fj-eyebrow" style="color:#E7C77A;border-color:#E7C77A;">${escapeHtml(t("app.brand"))}</span>
          <h2>${escapeHtml(t("auth.registerVisualTitle"))}</h2>
          <p>${escapeHtml(t("auth.registerVisualBody"))}</p>
        </div>
      </aside>
    </div>
  `;

  const passInput = container.querySelector("#reg-pass");
  const toggleBtn = container.querySelector("#toggle-reg-pass");
  toggleBtn?.addEventListener("click", () => {
    const show = passInput.type === "password";
    passInput.type = show ? "text" : "password";
    toggleBtn.textContent = show ? t("auth.hidePassword") : t("auth.showPassword");
    toggleBtn.setAttribute("aria-label", show ? t("auth.hidePassword") : t("auth.showPassword"));
  });

  const form = container.querySelector("#reg-form");
  const errBox = container.querySelector("#reg-err");
  const btn = container.querySelector("#reg-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.innerHTML = "";
    const password = container.querySelector("#reg-pass").value;
    const confirm = container.querySelector("#reg-confirm").value;
    if (password !== confirm) {
      errBox.innerHTML = renderAlert(t("auth.passwordsMismatch"));
      return;
    }
    btn.disabled = true;
    btn.textContent = t("auth.registering");
    try {
      await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: container.querySelector("#reg-name").value.trim(),
          phone: container.querySelector("#reg-phone").value.trim(),
          password,
          preferred_language: getLanguage(),
        }),
      });
      showToast(t("auth.registerSuccess"));
      navigate("/login");
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message || t("common.errorGeneric"));
      btn.disabled = false;
      btn.textContent = t("auth.registerBtn");
    }
  });
}

export function renderClaimPage(container, { navigate }) {
  container.innerHTML = `
    <div class="login-split">
      <section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;">
          <img src="/static/images/soil-sense-logo.png" alt="${escapeHtml(t("app.brand"))}" class="auth-brand-logo" />
          ${renderLanguageSelector({ compact: true })}
        </div>
        <h1>${escapeHtml(t("auth.claimTitle"))}</h1>
        <p class="page-subtitle">${escapeHtml(t("auth.claimSubtitle"))}</p>
        <div id="claim-err" style="margin-top:0.65rem;"></div>
        <form id="claim-form" class="form-stack" style="margin-top:0.85rem;">
          <div class="field">
            <label for="cl-phone">${escapeHtml(t("auth.phoneLabel"))} *</label>
            <input id="cl-phone" class="input" type="tel" placeholder="${escapeHtml(t("auth.phonePlaceholder"))}" required autocomplete="tel" />
          </div>
          <div class="field">
            <label for="cl-code">${escapeHtml(t("auth.claimCodeLabel"))} *</label>
            <input id="cl-code" class="input" type="text" required />
          </div>
          <div class="field">
            <label for="cl-pass">${escapeHtml(t("auth.newPasswordLabel"))} (${escapeHtml(t("auth.passwordMinHelp"))}) *</label>
            <div class="password-wrap">
              <input id="cl-pass" class="input" type="password" minlength="8" required autocomplete="new-password" />
              <button type="button" id="toggle-claim-pass" class="password-toggle" aria-label="${escapeHtml(t("auth.showPassword"))}">${escapeHtml(t("auth.showPassword"))}</button>
            </div>
          </div>
          <button id="cl-btn" type="submit" class="btn btn-primary">${escapeHtml(t("auth.activateBtn"))}</button>
        </form>
        <div class="action-row" style="margin-top:0.9rem;font-size:0.875rem;">
          <a href="/login" data-link>${escapeHtml(t("auth.backToSignIn"))}</a>
          <span>&middot;</span>
          <a href="/register" data-link>${escapeHtml(t("auth.newFarmer"))} ${escapeHtml(t("auth.createAccount"))}</a>
        </div>
      </section>

      <aside class="login-visual">
        <img src="/static/images/soil-sample.jpg" alt="Sealed soil sample collected from farmland" />
        <div class="login-visual-body">
          <span class="fj-eyebrow" style="color:#E7C77A;border-color:#E7C77A;">${escapeHtml(t("app.brand"))}</span>
          <h2>${escapeHtml(t("auth.claimTitle"))}</h2>
          <p>${escapeHtml(t("auth.claimSubtitle"))}</p>
        </div>
      </aside>
    </div>
  `;

  const passInput = container.querySelector("#cl-pass");
  const toggleBtn = container.querySelector("#toggle-claim-pass");
  toggleBtn?.addEventListener("click", () => {
    const show = passInput.type === "password";
    passInput.type = show ? "text" : "password";
    toggleBtn.textContent = show ? t("auth.hidePassword") : t("auth.showPassword");
    toggleBtn.setAttribute("aria-label", show ? t("auth.hidePassword") : t("auth.showPassword"));
  });

  const form = container.querySelector("#claim-form");
  const errBox = container.querySelector("#claim-err");
  const btn = container.querySelector("#cl-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.innerHTML = "";
    btn.disabled = true;
    btn.textContent = t("auth.activating");
    const phone = container.querySelector("#cl-phone").value.trim();
    const claim_code = container.querySelector("#cl-code").value.trim();
    const new_password = container.querySelector("#cl-pass").value;
    try {
      await apiRequest("/api/auth/claim/complete", {
        method: "POST",
        body: JSON.stringify({ phone, claim_code, new_password }),
      });
      showToast(t("auth.claimSuccess"));
      navigate("/login");
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message || t("common.errorGeneric"));
      btn.disabled = false;
      btn.textContent = t("auth.activateBtn");
    }
  });
}
