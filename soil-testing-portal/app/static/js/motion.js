import { animate, stagger } from "./vendor/anime.esm.min.js";

let activeInstances = [];
let activeObservers = [];

export function cleanupMotion() {
  activeInstances.forEach((inst) => {
    try {
      inst?.pause?.();
      inst?.revert?.();
    } catch {
      // Ignore cleanup errors
    }
  });
  activeInstances = [];
  activeObservers.forEach((obs) => obs.disconnect());
  activeObservers = [];
}

function isReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function animateHeroEntrance(root) {
  if (!root || isReducedMotion()) return;
  const targets = root.querySelectorAll("[data-hero-anim]");
  if (!targets.length) return;
  const inst = animate(targets, {
    opacity: [0, 1],
    translateY: [14, 0],
    duration: 360,
    delay: stagger(65),
    ease: "outCubic",
  });
  activeInstances.push(inst);
}

export function animateSoilHorizonSvg(root) {
  if (!root || isReducedMotion()) return;
  const svgEl = root.querySelector("#soil-profile-svg");
  if (!svgEl) return;

  const paths = svgEl.querySelectorAll("[data-draw]");
  paths.forEach((p) => {
    const len = typeof p.getTotalLength === "function" ? p.getTotalLength() : 200;
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
  });

  if (typeof IntersectionObserver === "undefined") return;
  const obs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const inst = animate(paths, {
          strokeDashoffset: 0,
          duration: 650,
          delay: stagger(80),
          ease: "outQuad",
        });
        activeInstances.push(inst);
        obs.disconnect();
      });
    },
    { threshold: 0.25 }
  );
  obs.observe(svgEl);
  activeObservers.push(obs);
}

export function animateCircularProgress(root) {
  if (!root || isReducedMotion()) return;
  const circles = root.querySelectorAll("[data-circ-progress]");
  circles.forEach((circle) => {
    const circ = Number(circle.dataset.circumference || 0);
    const target = Number(circle.dataset.targetOffset || 0);
    circle.style.strokeDashoffset = `${circ}`;
    const inst = animate(circle, {
      strokeDashoffset: [circ, target],
      duration: 620,
      ease: "outCubic",
    });
    activeInstances.push(inst);
  });
}

export function animateListItems(root) {
  if (!root || isReducedMotion()) return;
  const items = root.querySelectorAll("[data-anim-list-item]");
  if (!items.length) return;
  const inst = animate(items, {
    opacity: [0, 1],
    translateY: [10, 0],
    duration: 320,
    delay: stagger(55),
    ease: "outCubic",
  });
  activeInstances.push(inst);
}

export function animateJourneyBeam(root) {
  if (!root || isReducedMotion()) return;
  const beam = root.querySelector(".journey-rail-fill");
  if (!beam) return;
  const inst = animate(beam, {
    scaleY: [0, 1],
    duration: 520,
    ease: "outCubic",
  });
  activeInstances.push(inst);
}

export function animateProcessTimeline(root) {
  if (!root || isReducedMotion()) return;
  const section = root.querySelector("#process-timeline");
  if (!section) return;

  const line = section.querySelector("[data-process-line]");
  const stages = section.querySelectorAll("[data-process-stage]");
  if (!stages.length) return;

  if (line && typeof line.getTotalLength === "function") {
    const len = line.getTotalLength();
    line.style.strokeDasharray = `${len}`;
    line.style.strokeDashoffset = `${len}`;
  }

  stages.forEach((el) => {
    el.style.opacity = "0";
    el.style.transform = "translateY(14px)";
  });

  const triggerReveal = () => {
    if (line) {
      const lineInst = animate(line, {
        strokeDashoffset: 0,
        duration: 720,
        ease: "outCubic",
      });
      activeInstances.push(lineInst);
    }
    const stageInst = animate(stages, {
      opacity: [0, 1],
      translateY: [14, 0],
      duration: 380,
      delay: stagger(90),
      ease: "outCubic",
    });
    activeInstances.push(stageInst);
  };

  const rect = section.getBoundingClientRect();
  if (
    window.location.hash === "#how-it-works" ||
    rect.top < window.innerHeight * 0.95 ||
    typeof IntersectionObserver === "undefined"
  ) {
    triggerReveal();
    return;
  }

  const obs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        triggerReveal();
        obs.disconnect();
      });
    },
    { threshold: 0.04 }
  );
  obs.observe(section);
  activeObservers.push(obs);
}
