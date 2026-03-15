import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig, interpolate, Easing } from "remotion";
import { loadFont as loadJetBrains } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { AnimatedCounter } from "../components/AnimatedCounter";

const { fontFamily: codeFontFamily } = loadJetBrains("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});

const { fontFamily: uiFontFamily } = loadInter("normal", {
  weights: ["400", "600", "700", "800"],
  subsets: ["latin"],
});

type BarProps = {
  label: string;
  sublabel: string;
  width: number;
  color: string;
  delay: number;
};

const Bar: React.FC<BarProps> = ({ label, sublabel, width, color, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const entrance = spring({
    frame: frame - delay,
    fps,
    config: { damping: 200 },
    durationInFrames: fps * 1.5,
  });

  const barWidth = interpolate(entrance, [0, 1], [0, width]);
  const labelOpacity = interpolate(entrance, [0, 0.3, 1], [0, 1, 1]);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 20, width: "100%" }}>
      <div
        style={{
          fontFamily: uiFontFamily,
          fontSize: 22,
          color: "#a1a1aa",
          width: 120,
          textAlign: "right",
          fontWeight: 600,
        }}
      >
        {label}
      </div>
      <div style={{ flex: 1, position: "relative", height: 52 }}>
        <div
          style={{
            height: "100%",
            width: `${barWidth}%`,
            background: `linear-gradient(90deg, ${color}cc, ${color})`,
            borderRadius: 8,
            boxShadow: `0 0 20px ${color}40`,
          }}
        />
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "50%",
            transform: "translateY(-50%)",
            opacity: labelOpacity,
            fontFamily: uiFontFamily,
            fontSize: 16,
            color: "#71717a",
            paddingRight: 8,
          }}
        >
          {sublabel}
        </div>
      </div>
    </div>
  );
};

export const Performance: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const badgeEntrance = spring({
    frame: frame - fps * 3,
    fps,
    config: { damping: 8, stiffness: 200 },
  });

  const badgeScale = interpolate(badgeEntrance, [0, 1], [0, 1]);
  const badgeOpacity = interpolate(badgeEntrance, [0, 1], [0, 1]);

  const counterDelay = fps * 3.5;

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
          Performance
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 24, width: "100%" }}>
          <Bar
            label="unsafe"
            sublabel="blocked by CSP"
            width={95}
            color="#ef4444"
            delay={fps * 0.3}
          />
          <Bar
            label="Jexl"
            sublabel="340K ops/sec"
            width={1.1}
            color="#71717a"
            delay={fps * 0.6}
          />
          <Bar
            label="bonsai-js"
            sublabel="30M ops/sec"
            width={95}
            color="#22c55e"
            delay={fps * 0.9}
          />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: 16,
          }}
        >
          <div
            style={{
              opacity: badgeOpacity,
              transform: `scale(${badgeScale})`,
              fontFamily: uiFontFamily,
              fontSize: 72,
              fontWeight: 800,
              color: "#22c55e",
              textShadow: "0 0 40px #22c55e40",
            }}
          >
            88x faster
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
            }}
          >
            <AnimatedCounter
              to={30000000}
              startFrame={counterDelay}
              durationInSeconds={1.5}
              format={(v) => v.toLocaleString()}
              style={{
                fontFamily: codeFontFamily,
                fontSize: 48,
                fontWeight: 700,
                color: "#ffffff",
              }}
            />
            <span
              style={{
                fontFamily: uiFontFamily,
                fontSize: 20,
                color: "#71717a",
                marginTop: 4,
              }}
            >
              ops/sec
            </span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
