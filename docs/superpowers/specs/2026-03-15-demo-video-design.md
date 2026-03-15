# bonsai-js Demo Video Design

## Overview

A ~45 second GitHub hero video showcasing bonsai-js — a safe, zero-dependency expression language for JavaScript. The video is designed for autoplay in a README, with no audio, dark developer-focused aesthetic.

## Format

- **Resolution:** 1920x1080
- **FPS:** 30
- **Duration:** ~45 seconds (1350 frames)
- **Audio:** None
- **Technology:** Remotion (React-based video framework)

## Visual Style

- **Background:** Deep dark (#0a0a0a) with subtle radial gradient
- **Code font:** JetBrains Mono via @remotion/google-fonts
- **UI font:** Inter via @remotion/google-fonts
- **Accent colors:**
  - Green (#22c55e) — bonsai brand, success states
  - Red (#ef4444) — errors, unsafe
  - Blue (#3b82f6) — highlights
  - Gray (#a1a1aa) — secondary text
- **Transitions:** Fade between scenes (~15 frames)
- **Motion:** Spring animations (damping: 200 smooth, damping: 8 bouncy)

## Scene Breakdown

### Scene 1 — Hero Intro (frames 0-150, 5s)

- "bonsai-js" springs in large, bold, monospace
- Tagline fades in: "A safe expression language for JavaScript"
- Three pill badges stagger in: `Zero Dependencies` · `30M ops/sec` · `Any Runtime`

### Scene 2 — Expression Eval (frames 150-420, 9s)

- Code editor panel with dark background and subtle border
- Expression types out character by character: `user.age >= 18 && user.plan == "pro"`
- Context object fades in: `{ user: { age: 25, plan: "pro" } }`
- Green result springs in: `-> true`

### Scene 3 — Pipe Operator & Stdlib (frames 420-690, 9s)

- New code panel, expression types: `name |> trim |> upper`
- Shows input `"  dan  "` then output `"DAN"` with animated arrow
- Second example: `users |> filter(.age >= 18) |> map(.name)`
- Pipeline flows left to right visually

### Scene 4 — Performance (frames 690-960, 9s)

- Animated horizontal bar chart
- Three bars grow: unsafe alternative (red), Jexl (gray), bonsai-js (green, 88x longer)
- `88x faster` label springs in bold
- Counter animates 0 to 30,000,000 ops/sec

### Scene 5 — Safety (frames 960-1200, 8s)

- Code attempt: `obj.__proto__` with red SecurityError
- Shield icon appears
- Staggered list: Prototype pollution blocked, Depth limits, Timeouts, Property allowlists

### Scene 6 — CTA Outro (frames 1200-1350, 5s)

- Logo springs back
- `npm install bonsai-js` code block
- Tagline: "Safe expressions. Blazing fast."

## Project Structure

```
demo-video/
  package.json
  tsconfig.json
  src/
    Root.tsx              # Composition definition
    DemoVideo.tsx         # Main composition component
    scenes/
      HeroIntro.tsx
      ExpressionEval.tsx
      PipeOperator.tsx
      Performance.tsx
      Safety.tsx
      CtaOutro.tsx
    components/
      CodePanel.tsx       # Reusable code editor panel
      TypewriterText.tsx
      PillBadge.tsx
      AnimatedCounter.tsx
```

## Dependencies

- remotion
- @remotion/cli
- @remotion/transitions
- @remotion/google-fonts
- react, react-dom
- typescript
