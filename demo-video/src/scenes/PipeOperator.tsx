import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig, interpolate, Sequence } from "remotion";
import { loadFont as loadJetBrains } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { CodePanel } from "../components/CodePanel";
import { TypewriterText } from "../components/TypewriterText";

const { fontFamily: codeFontFamily } = loadJetBrains("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});

const { fontFamily: uiFontFamily } = loadInter("normal", {
  weights: ["400", "600"],
  subsets: ["latin"],
});

const PipeStep: React.FC<{
  label: string;
  value: string;
  delay: number;
  color: string;
  isLast?: boolean;
}> = ({ label, value, delay, color, isLast }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const entrance = spring({
    frame: frame - delay,
    fps,
    config: { damping: 200 },
  });

  const opacity = interpolate(entrance, [0, 1], [0, 1]);
  const scale = interpolate(entrance, [0, 1], [0.8, 1]);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div
        style={{
          opacity,
          transform: `scale(${scale})`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
        }}
      >
        <div
          style={{
            fontFamily: codeFontFamily,
            fontSize: 18,
            color: "#71717a",
            textTransform: "uppercase",
            letterSpacing: 1,
          }}
        >
          {label}
        </div>
        <div
          style={{
            fontFamily: codeFontFamily,
            fontSize: 28,
            color,
            background: `${color}15`,
            border: `1px solid ${color}30`,
            borderRadius: 12,
            padding: "8px 20px",
            fontWeight: 700,
          }}
        >
          {value}
        </div>
      </div>
      {!isLast && (
        <div
          style={{
            opacity,
            fontSize: 32,
            color: "#3b82f6",
            fontFamily: codeFontFamily,
          }}
        >
          |&gt;
        </div>
      )}
    </div>
  );
};

export const PipeOperator: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const expression1 = "name |> trim |> upper";
  const expression2 = 'users |> filter(.age >= 18) |> map(.name)';

  const expr1TypeDuration = (expression1.length / 20) * fps;
  const pipelineDelay = expr1TypeDuration + fps * 0.5;

  const scene2Start = fps * 4.5;
  const scene2Opacity = interpolate(frame, [scene2Start - fps * 0.3, scene2Start], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: 80,
        background: "transparent",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 40, width: "100%" }}>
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
          Pipe Operator & Stdlib
        </div>

        {/* Example 1 */}
        <CodePanel startFrame={0}>
          <div
            style={{
              fontFamily: codeFontFamily,
              fontSize: 32,
              color: "#e4e4e7",
            }}
          >
            <TypewriterText text={expression1} charsPerSecond={20} />
          </div>
        </CodePanel>

        <div style={{ display: "flex", alignItems: "center", gap: 20, justifyContent: "center" }}>
          <PipeStep label="input" value='"  dan  "' delay={pipelineDelay} color="#a1a1aa" />
          <PipeStep label="trim" value='"dan"' delay={pipelineDelay + fps * 0.4} color="#3b82f6" />
          <PipeStep label="upper" value='"DAN"' delay={pipelineDelay + fps * 0.8} color="#22c55e" isLast />
        </div>

        {/* Example 2 */}
        <div style={{ opacity: scene2Opacity }}>
          <Sequence from={Math.round(scene2Start)} layout="none">
            <CodePanel startFrame={0}>
              <div
                style={{
                  fontFamily: codeFontFamily,
                  fontSize: 28,
                  color: "#e4e4e7",
                }}
              >
                <TypewriterText text={expression2} charsPerSecond={25} />
              </div>
            </CodePanel>
          </Sequence>
        </div>
      </div>
    </AbsoluteFill>
  );
};
