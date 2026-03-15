import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig, interpolate } from "remotion";
import { loadFont as loadJetBrains } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";

const { fontFamily: codeFontFamily } = loadJetBrains("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});

const { fontFamily: uiFontFamily } = loadInter("normal", {
  weights: ["400", "600", "700"],
  subsets: ["latin"],
});

export const CtaOutro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoEntrance = spring({
    frame,
    fps,
    config: { damping: 200 },
  });

  const logoScale = interpolate(logoEntrance, [0, 1], [0.9, 1]);
  const logoOpacity = interpolate(logoEntrance, [0, 1], [0, 1]);

  const installEntrance = spring({
    frame: frame - fps * 0.6,
    fps,
    config: { damping: 200 },
  });

  const installOpacity = interpolate(installEntrance, [0, 1], [0, 1]);
  const installY = interpolate(installEntrance, [0, 1], [15, 0]);

  const taglineEntrance = spring({
    frame: frame - fps * 1.2,
    fps,
    config: { damping: 200 },
  });

  const taglineOpacity = interpolate(taglineEntrance, [0, 1], [0, 1]);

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
          gap: 32,
        }}
      >
        <div
          style={{
            fontFamily: codeFontFamily,
            fontSize: 100,
            fontWeight: 700,
            opacity: logoOpacity,
            transform: `scale(${logoScale})`,
            letterSpacing: -2,
          }}
        >
          <span style={{ color: "#22c55e" }}>bonsai</span>
          <span style={{ color: "#71717a" }}>-js</span>
        </div>

        <div
          style={{
            opacity: installOpacity,
            transform: `translateY(${installY}px)`,
            fontFamily: codeFontFamily,
            fontSize: 32,
            color: "#a1a1aa",
            background: "#151518",
            border: "1px solid #2a2a2e",
            borderRadius: 12,
            padding: "16px 32px",
          }}
        >
          <span style={{ color: "#71717a" }}>$ </span>
          <span style={{ color: "#22c55e" }}>npm install</span>
          <span style={{ color: "#e4e4e7" }}> bonsai-js</span>
        </div>

        <div
          style={{
            opacity: taglineOpacity,
            fontFamily: uiFontFamily,
            fontSize: 28,
            fontWeight: 600,
            color: "#71717a",
            letterSpacing: 1,
          }}
        >
          Safe expressions. Blazing fast.
        </div>
      </div>
    </AbsoluteFill>
  );
};
