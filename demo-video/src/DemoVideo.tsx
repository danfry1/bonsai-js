import { AbsoluteFill } from "remotion";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { HeroIntro } from "./scenes/HeroIntro";
import { ExpressionEval } from "./scenes/ExpressionEval";
import { PipeOperator } from "./scenes/PipeOperator";
import { Performance } from "./scenes/Performance";
import { Safety } from "./scenes/Safety";
import { CtaOutro } from "./scenes/CtaOutro";

const FADE_DURATION = 15;

export const DemoVideo: React.FC = () => {
  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(ellipse at center, #141414 0%, #0a0a0a 70%)",
      }}
    >
      <TransitionSeries>
        <TransitionSeries.Sequence durationInFrames={150}>
          <HeroIntro />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={fade()}
          timing={linearTiming({ durationInFrames: FADE_DURATION })}
        />

        <TransitionSeries.Sequence durationInFrames={270}>
          <ExpressionEval />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={fade()}
          timing={linearTiming({ durationInFrames: FADE_DURATION })}
        />

        <TransitionSeries.Sequence durationInFrames={270}>
          <PipeOperator />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={fade()}
          timing={linearTiming({ durationInFrames: FADE_DURATION })}
        />

        <TransitionSeries.Sequence durationInFrames={270}>
          <Performance />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={fade()}
          timing={linearTiming({ durationInFrames: FADE_DURATION })}
        />

        <TransitionSeries.Sequence durationInFrames={240}>
          <Safety />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={fade()}
          timing={linearTiming({ durationInFrames: FADE_DURATION })}
        />

        <TransitionSeries.Sequence durationInFrames={150}>
          <CtaOutro />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  );
};
