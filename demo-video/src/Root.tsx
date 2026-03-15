import { Composition } from "remotion";
import { DemoVideo } from "./DemoVideo";

// Total: 150 + 270 + 270 + 270 + 240 + 150 = 1350 frames
// Minus transitions: 5 * 15 = 75 frames
// Effective: 1275 frames = 42.5 seconds at 30fps

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="DemoVideo"
      component={DemoVideo}
      durationInFrames={1275}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
