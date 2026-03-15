import { spring, useCurrentFrame, useVideoConfig, interpolate } from "remotion";

type PillBadgeProps = {
  text: string;
  color?: string;
  delay?: number;
};

export const PillBadge: React.FC<PillBadgeProps> = ({
  text,
  color = "#22c55e",
  delay = 0,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const entrance = spring({
    frame,
    fps,
    delay,
    config: { damping: 200 },
  });

  const scale = interpolate(entrance, [0, 1], [0.85, 1]);
  const opacity = interpolate(entrance, [0, 1], [0, 1]);

  return (
    <div
      style={{
        opacity,
        transform: `scale(${scale})`,
        display: "inline-flex",
        alignItems: "center",
        padding: "10px 24px",
        borderRadius: 999,
        border: `1px solid ${color}40`,
        background: `${color}15`,
        fontSize: 22,
        fontWeight: 600,
        color,
        fontFamily: "Inter, sans-serif",
        letterSpacing: 0.5,
      }}
    >
      {text}
    </div>
  );
};
