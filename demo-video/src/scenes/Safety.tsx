import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig, interpolate } from "remotion";
import { loadFont as loadJetBrains } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { CodePanel } from "../components/CodePanel";
import { TypewriterText } from "../components/TypewriterText";

const { fontFamily: codeFontFamily } = loadJetBrains("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});

const { fontFamily: uiFontFamily } = loadInter("normal", {
  weights: ["400", "600", "700"],
  subsets: ["latin"],
});

const FEATURES = [
  "Prototype pollution blocked",
  "Max depth enforcement",
  "Cooperative timeouts",
  "Property allowlists",
];

export const Safety: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const errorExpression = "obj.__proto__";
  const typingDuration = (errorExpression.length / 20) * fps;
  const errorDelay = typingDuration + fps * 0.5;

  const errorEntrance = spring({
    frame: frame - errorDelay,
    fps,
    config: { damping: 200 },
  });

  const errorScale = interpolate(errorEntrance, [0, 1], [0.8, 1]);
  const errorOpacity = interpolate(errorEntrance, [0, 1], [0, 1]);

  const shieldDelay = errorDelay + fps * 0.5;
  const shieldEntrance = spring({
    frame: frame - shieldDelay,
    fps,
    config: { damping: 200 },
  });
  const shieldScale = interpolate(shieldEntrance, [0, 1], [0, 1]);

  const featuresStartDelay = shieldDelay + fps * 0.5;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: 80,
        background: "transparent",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 32, width: "100%" }}>
        <div
          style={{
            fontFamily: uiFontFamily,
            fontSize: 20,
            color: "#71717a",
            textTransform: "uppercase",
            letterSpacing: 2,
            fontWeight: 600,
          }}
        >
          Security Built In
        </div>

        <CodePanel startFrame={0}>
          <div
            style={{
              fontFamily: codeFontFamily,
              fontSize: 32,
              color: "#e4e4e7",
            }}
          >
            <TypewriterText text={errorExpression} charsPerSecond={15} cursorColor="#ef4444" />
          </div>
        </CodePanel>

        <div
          style={{
            opacity: errorOpacity,
            transform: `scale(${errorScale})`,
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginLeft: 16,
          }}
        >
          <div
            style={{
              fontFamily: codeFontFamily,
              fontSize: 28,
              color: "#ef4444",
              background: "#ef444415",
              border: "1px solid #ef444430",
              borderRadius: 12,
              padding: "12px 24px",
              display: "flex",
              alignItems: "center",
              gap: 12,
            }}
          >
            <span style={{ fontSize: 24 }}>&#x26D4;</span>
            BonsaiSecurityError: Property &quot;__proto__&quot; is blocked
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-start", gap: 32, marginTop: 8 }}>
          {/* Shield */}
          <div
            style={{
              transform: `scale(${shieldScale})`,
              fontSize: 80,
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            &#x1F6E1;
          </div>

          {/* Feature list */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {FEATURES.map((feature, i) => {
              const featureEntrance = spring({
                frame: frame - featuresStartDelay - i * fps * 0.3,
                fps,
                config: { damping: 200 },
              });

              const featureOpacity = interpolate(featureEntrance, [0, 1], [0, 1]);
              const featureX = interpolate(featureEntrance, [0, 1], [-20, 0]);

              return (
                <div
                  key={feature}
                  style={{
                    opacity: featureOpacity,
                    transform: `translateX(${featureX}px)`,
                    fontFamily: uiFontFamily,
                    fontSize: 28,
                    color: "#e4e4e7",
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <span style={{ color: "#22c55e", fontSize: 22 }}>&#x2713;</span>
                  {feature}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
