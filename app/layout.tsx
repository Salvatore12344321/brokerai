@import "tailwindcss";

:root {
  --background: #f3efe6;
  --foreground: #1c1915;
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
}

body {
  background: var(--background);
  color: var(--foreground);
  font-family: var(--font-sans), sans-serif;
}

.notizie-pista {
  animation: notizie-scorri 42s linear infinite;
}

.notizie-scorrevoli:hover .notizie-pista {
  animation-play-state: paused;
}

@keyframes notizie-scorri {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .notizie-pista {
    animation: none;
  }
}
