import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig, interpolate } from "remotion";
import { loadFont as loadJetBrains } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { PillBadge } from "../components/PillBadge";

const { fontFamily: codeFontFamily } = loadJetBrains("normal", {
  weights: ["700"],
  subsets: ["latin"],
});

const { fontFamily: uiFontFamily } = loadInter("normal", {
  weights: ["400", "600"],
  subsets: ["latin"],
});

export const HeroIntro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleEntrance = spring({
    frame,
    fps,
    config: { damping: 200 },
  });

  const titleScale = interpolate(titleEntrance, [0, 1], [0.7, 1]);
  const titleOpacity = interpolate(titleEntrance, [0, 1], [0, 1]);

  const taglineOpacity = interpolate(frame, [fps * 0.8, fps * 1.5], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const taglineY = interpolate(frame, [fps * 0.8, fps * 1.5], [15, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        background: "transparent",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 24,
        }}
      >
        <div
          style={{
            fontFamily: codeFontFamily,
            fontSize: 120,
            fontWeight: 700,
            color: "#ffffff",
            opacity: titleOpacity,
            transform: `scale(${titleScale})`,
            letterSpacing: -2,
          }}
        >
          <span style={{ color: "#22c55e" }}>bonsai</span>
          <span style={{ color: "#71717a" }}>-js</span>
        </div>

        <div
          style={{
            fontFamily: uiFontFamily,
            fontSize: 32,
            color: "#a1a1aa",
            opacity: taglineOpacity,
            transform: `translateY(${taglineY}px)`,
            fontWeight: 400,
          }}
        >
          A safe expression language for JavaScript
        </div>

        <div
          style={{
            display: "flex",
            gap: 16,
            marginTop: 16,
          }}
        >
          <PillBadge text="Zero Dependencies" color="#22c55e" delay={fps * 2} />
          <PillBadge text="30M ops/sec" color="#3b82f6" delay={fps * 2.3} />
          <PillBadge text="Any Runtime" color="#a855f7" delay={fps * 2.6} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
