export function playWarningTone() {
  const Context = window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;

  const context = new Context();
  const now = context.currentTime;
  const gain = context.createGain();
  gain.connect(context.destination);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

  const tone = context.createOscillator();
  tone.type = "triangle";
  tone.frequency.setValueAtTime(880, now);
  tone.frequency.setValueAtTime(523, now + 0.16);
  tone.connect(gain);
  tone.start(now);
  tone.stop(now + 0.5);
  tone.onended = () => {
    void context.close();
  };
  void context.resume();
}

export function playCriticalAlarm() {
  const Context = window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;

  const context = new Context();
  const now = context.currentTime;
  const gain = context.createGain();
  gain.connect(context.destination);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.32, now + 0.015);
  gain.gain.setValueAtTime(0.32, now + 0.95);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

  const tone = context.createOscillator();
  tone.type = "square";
  tone.frequency.setValueAtTime(932, now);
  tone.frequency.setValueAtTime(466, now + 0.16);
  tone.frequency.setValueAtTime(932, now + 0.32);
  tone.frequency.setValueAtTime(466, now + 0.48);
  tone.frequency.setValueAtTime(932, now + 0.64);
  tone.frequency.setValueAtTime(349, now + 0.8);
  tone.connect(gain);
  tone.start(now);
  tone.stop(now + 1.2);
  tone.onended = () => {
    void context.close();
  };
  void context.resume();
}
