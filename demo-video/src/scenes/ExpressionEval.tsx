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
  weights: ["400", "600"],
  subsets: ["latin"],
});

export const ExpressionEval: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // The full API call typed out line by line
  const line1 = "evaluateSync(";
  const line2 = '  \'user.age >= 18 && user.plan == "pro"\',';
  const line3 = "  { user: { age: 25, plan: \"pro\" } }";
  const line4 = ")";

  const line1Chars = line1.length;
  const line2Chars = line2.length;
  const line3Chars = line3.length;
  const line4Chars = line4.length;
  const totalChars = line1Chars + line2Chars + line3Chars + line4Chars;

  const charsPerSecond = 30;
  const typingDuration = (totalChars / charsPerSecond) * fps;

  const localFrame = frame;
  const charsTyped = Math.min(
    Math.floor(localFrame * (charsPerSecond / fps)),
    totalChars,
  );

  // Determine what's visible
  const getLineText = (lineStart: number, lineLength: number, text: string) => {
    if (charsTyped <= lineStart) return "";
    const lineChars = Math.min(charsTyped - lineStart, lineLength);
    return text.slice(0, lineChars);
  };

  const visibleLine1 = getLineText(0, line1Chars, line1);
  const visibleLine2 = getLineText(line1Chars, line2Chars, line2);
  const visibleLine3 = getLineText(line1Chars + line2Chars, line3Chars, line3);
  const visibleLine4 = getLineText(line1Chars + line2Chars + line3Chars, line4Chars, line4);
  const isTypingDone = charsTyped >= totalChars;

  const cursorBlink = isTypingDone
    ? interpolate(frame % (fps * 0.8), [0, fps * 0.4, fps * 0.4 + 1, fps * 0.8], [1, 1, 0, 0], {
        extrapolateRight: "clamp",
      })
    : 1;

  // Determine which line the cursor is on
  let cursorLine = 0;
  if (charsTyped > line1Chars) cursorLine = 1;
  if (charsTyped > line1Chars + line2Chars) cursorLine = 2;
  if (charsTyped > line1Chars + line2Chars + line3Chars) cursorLine = 3;

  const resultDelay = typingDuration + fps * 0.8;
  const resultEntrance = spring({
    frame: frame - resultDelay,
    fps,
    config: { damping: 200 },
  });
  const resultOpacity = interpolate(resultEntrance, [0, 1], [0, 1]);
  const resultY = interpolate(resultEntrance, [0, 1], [10, 0]);

  const cursor = (
    <span style={{ opacity: cursorBlink, color: "#22c55e", fontWeight: "normal" }}>|</span>
  );

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: 80,
        background: "transparent",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 24, width: "100%" }}>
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
          Expression Evaluation
        </div>

        <CodePanel startFrame={0} title="bonsai-js">
          <div
            style={{
              fontFamily: codeFontFamily,
              fontSize: 28,
              color: "#e4e4e7",
              lineHeight: 1.8,
              whiteSpace: "pre",
            }}
          >
            <div>
              <span style={{ color: "#3b82f6" }}>{visibleLine1.slice(0, 12)}</span>
              <span style={{ color: "#e4e4e7" }}>{visibleLine1.slice(12)}</span>
              {cursorLine === 0 && cursor}
            </div>
            {charsTyped > line1Chars && (
              <div>
                <span style={{ color: "#f59e0b" }}>{visibleLine2}</span>
                {cursorLine === 1 && cursor}
              </div>
            )}
            {charsTyped > line1Chars + line2Chars && (
              <div>
                <span style={{ color: "#a1a1aa" }}>{visibleLine3}</span>
                {cursorLine === 2 && cursor}
              </div>
            )}
            {charsTyped > line1Chars + line2Chars + line3Chars && (
              <div>
                <span style={{ color: "#e4e4e7" }}>{visibleLine4}</span>
                {cursorLine === 3 && cursor}
              </div>
            )}
          </div>
        </CodePanel>

        <div
          style={{
            opacity: resultOpacity,
            transform: `translateY(${resultY}px)`,
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginLeft: 16,
          }}
        >
          <span style={{ fontSize: 40, color: "#22c55e", fontFamily: codeFontFamily, fontWeight: 700 }}>
            → true
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
