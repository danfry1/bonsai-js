import { useCurrentFrame, useVideoConfig, interpolate, Easing } from "remotion";

type AnimatedCounterProps = {
  from?: number;
  to: number;
  startFrame?: number;
  durationInSeconds?: number;
  format?: (value: number) => string;
  style?: React.CSSProperties;
};

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  from = 0,
  to,
  startFrame = 0,
  durationInSeconds = 2,
  format = (v) => v.toLocaleString(),
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const localFrame = frame - startFrame;
  const durationInFrames = durationInSeconds * fps;

  const progress = interpolate(localFrame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.quad),
  });

  const value = Math.round(from + (to - from) * progress);

  return <span style={style}>{format(value)}</span>;
};
