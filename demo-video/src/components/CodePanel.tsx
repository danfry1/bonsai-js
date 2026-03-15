import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type CodePanelProps = {
  children: React.ReactNode;
  startFrame?: number;
  title?: string;
};

export const CodePanel: React.FC<CodePanelProps> = ({
  children,
  startFrame = 0,
  title,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const entrance = spring({
    frame: frame - startFrame,
    fps,
    config: { damping: 200 },
  });

  const opacity = interpolate(entrance, [0, 1], [0, 1]);
  const translateY = interpolate(entrance, [0, 1], [20, 0]);

  return (
    <div
      style={{
        opacity,
        transform: `translateY(${translateY}px)`,
        background: "#151518",
        borderRadius: 16,
        border: "1px solid #2a2a2e",
        padding: 32,
        width: "100%",
        maxWidth: 1400,
        position: "relative",
      }}
    >
      {title && (
        <div
          style={{
            position: "absolute",
            top: -14,
            left: 24,
            background: "#151518",
            padding: "0 12px",
            fontSize: 14,
            color: "#71717a",
            fontFamily: "Inter, sans-serif",
            letterSpacing: 1,
            textTransform: "uppercase",
          }}
        >
          {title}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#ef4444" }} />
        <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#eab308" }} />
        <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#22c55e" }} />
      </div>
      {children}
    </div>
  );
};
