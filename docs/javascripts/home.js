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
