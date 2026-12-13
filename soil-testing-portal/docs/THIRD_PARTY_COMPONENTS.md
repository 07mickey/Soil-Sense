# Third-Party UI Component & Asset Attributions

Soil Sense adapts structural, layout, and interaction patterns from open-source and free community UI libraries into native HTML, CSS, and Vanilla JavaScript (without introducing React or Tailwind CSS).

## Adapted UI Component Patterns

1. **Magic UI — Animated Circular Progress Bar**
   - **Source:** https://magicui.design/docs/components/animated-circular-progress-bar
   - **Author:** Magic UI (Dillion Verma)
   - **License:** MIT License
   - **Usage:** Adapted the SVG `stroke-dasharray` / `stroke-dashoffset` circular progress gauge into `app/static/js/ui.js` and `app/static/js/motion.js` to display verified stage completion (`completedStages / 13`) on the Farmer Sample Tracking page.

2. **Magic UI — Animated List**
   - **Source:** https://magicui.design/docs/components/animated-list
   - **Author:** Magic UI (Dillion Verma)
   - **License:** MIT License
   - **Usage:** Adapted the staggered sequential feed pattern into native HTML/CSS + Anime.js (`animateListItems`) for the **Recent Updates** feed on `/farmer/requests/:id`, with `prefers-reduced-motion` support.

3. **21st.dev — Progress Indicator & Timeline Progress**
   - **Source:** https://21st.dev/%40robertlib/components/progress, https://21st.dev/community/components/explore/timeline-component & https://21st.dev/community/components/explore/timeline-ui-component
   - **Author:** `@robertlib` and 21st.dev community contributors
   - **License:** MIT / Per-component open registry license
   - **Usage:** Adapted the determinate step-progress indicator and status-coded stage milestone structure into `.progress-linear` and `.journey-timeline` on `/farmer/requests/:id`, and the horizontal-to-vertical 5-stage process timeline (`.process-timeline`) in `app/static/js/pages/public.js` and `app/static/css/app.css`.

4. **Aceternity UI — Timeline**
   - **Source:** https://ui.aceternity.com/components/timeline
   - **Author:** Aceternity UI
   - **License:** Aceternity License (free for personal and commercial application use; not redistributed as a template/component library)
   - **Usage:** Inspired the connected vertical progress beam (`.journey-rail-fill`) and sticky/anchored milestone layout adapted into native CSS and Anime.js.

## Motion Library

- **Anime.js v4.5.0**
  - **Source:** https://animejs.com / https://github.com/juliangarnier/anime
  - **License:** MIT License
  - **Location:** `app/static/js/vendor/anime.esm.min.js`
