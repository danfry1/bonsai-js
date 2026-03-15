import { useCurrentFrame, useVideoConfig, interpolate } from "remotion";

type TypewriterTextProps = {
  text: string;
  startFrame?: number;
  charsPerSecond?: number;
  style?: React.CSSProperties;
  cursorColor?: string;
};

export const TypewriterText: React.FC<TypewriterTextProps> = ({
  text,
  startFrame = 0,
  charsPerSecond = 20,
  style,
  cursorColor = "#22c55e",
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const localFrame = frame - startFrame;
  if (localFrame < 0) return null;

  const charsPerFrame = charsPerSecond / fps;
  const charCount = Math.min(
    Math.floor(localFrame * charsPerFrame),
    text.length,
  );
  const displayText = text.slice(0, charCount);
  const isComplete = charCount >= text.length;

  const cursorOpacity = isComplete
    ? interpolate(localFrame % (fps * 0.8), [0, fps * 0.4, fps * 0.4 + 1, fps * 0.8], [1, 1, 0, 0], {
        extrapolateRight: "clamp",
      })
    : 1;

  return (
    <span style={style}>
      {displayText}
      <span
        style={{
          opacity: cursorOpacity,
          color: cursorColor,
          fontWeight: "normal",
        }}
      >
        |
      </span>
    </span>
  );
};
