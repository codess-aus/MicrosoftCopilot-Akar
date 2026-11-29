// Sound is generated locally and starts only after an explicit visitor action.
const soundButton = document.querySelector(".sound-toggle");
const soundLabel = document.querySelector(".sound-label");
const AudioContextClass = window.AudioContext || window.webkitAudioContext;

if (soundButton && soundLabel && AudioContextClass) {
  let context;
  let gain;
  soundButton.hidden = false;

  soundButton.addEventListener("click", async () => {
    try {
      if (!context) {
        context = new AudioContextClass();
        gain = context.createGain();
        gain.gain.value = 0.025;
        gain.connect(context.destination);
        [110, 164.81, 220].forEach((frequency) => {
          const oscillator = context.createOscillator();
          oscillator.type = "sine";
          oscillator.frequency.value = frequency;
          oscillator.connect(gain);
          oscillator.start();
        });
      }

      if (soundButton.getAttribute("aria-pressed") === "true") {
        await context.suspend();
      } else {
        await context.resume();
      }
      const playing = context.state === "running";
      soundButton.setAttribute("aria-pressed", String(playing));
      soundLabel.textContent = playing ? "SOUND ON" : "SOUND OFF";
    } catch (error) {
      soundLabel.textContent = "SOUND UNAVAILABLE";
      soundButton.disabled = true;
      console.error("Unable to play ambient sound:", error);
    }
  });
}

const motionButton = document.querySelector(".motion-toggle");
const motionLabel = document.querySelector(".motion-label");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

if (motionButton && motionLabel) {
  const updateMotionControl = () => {
    motionButton.hidden = reducedMotion.matches;
  };
  updateMotionControl();
  reducedMotion.addEventListener("change", updateMotionControl);

  motionButton.addEventListener("click", () => {
    const paused = motionButton.getAttribute("aria-pressed") !== "true";
    document.documentElement.classList.toggle("motion-paused", paused);
    motionButton.setAttribute("aria-pressed", String(paused));
    motionLabel.textContent = paused ? "RESUME MOTION" : "PAUSE MOTION";
  });
}

// Content remains visible without JavaScript or when reduced motion is requested.
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in-view");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });

  document.querySelectorAll(".intro-grid, .stat-row, .manifesto-content, .section-heading, .method-card, .people-copy, .pitch-card, .closing h2").forEach((element) => {
    element.classList.add("reveal");
    observer.observe(element);
  });
}
