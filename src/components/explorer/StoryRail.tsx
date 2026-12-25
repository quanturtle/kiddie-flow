import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, X, BookOpen } from 'lucide-react';
import { useStore } from '../../store/flowStore';
import { HARD_SHADOW, SOFT_SHADOW, ACCENT } from '../../theme/nodeTheme';

export function StoryRail() {
  const graphDocument = useStore(s => s.graphDocument);
  const activeStoryId = useStore(s => s.activeStoryId);
  const activeStoryStepIndex = useStore(s => s.activeStoryStepIndex);
  const setActiveStory = useStore(s => s.setActiveStory);
  const goToStoryStep = useStore(s => s.goToStoryStep);

  const story = graphDocument?.stories.find(st => st.id === activeStoryId);

  useEffect(() => {
    if (!story) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      if (isEditable) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToStoryStep(activeStoryStepIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToStoryStep(activeStoryStepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStoryStepIndex, goToStoryStep, story]);

  if (!story || story.steps.length === 0) return null;

  const step = story.steps[activeStoryStepIndex] ?? story.steps[0];
  const total = story.steps.length;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 w-[560px] max-w-[92vw]">
      <div className={`bg-white border-4 border-black rounded-2xl p-4 ${HARD_SHADOW}`}>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md bg-lime-300 border-2 border-black flex items-center justify-center shrink-0">
              <BookOpen className="w-3.5 h-3.5" />
            </span>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-gray-600 truncate">
              {story.title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2 py-0.5 bg-gray-100 border border-black rounded text-[11px] font-mono font-bold">
              Step {activeStoryStepIndex + 1} / {total}
            </span>
            <button
              type="button"
              onClick={() => setActiveStory(null)}
              aria-label="Close walkthrough"
              className="p-1 border-2 border-black rounded-lg hover:bg-gray-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <h3 className="font-extrabold text-sm">{step.title}</h3>
        <p className="text-xs text-gray-700 mt-1 leading-relaxed">{step.narrative}</p>

        <div className="flex items-center justify-between mt-3 pt-2.5 border-t-2 border-black">
          <button
            type="button"
            disabled={activeStoryStepIndex <= 0}
            onClick={() => goToStoryStep(activeStoryStepIndex - 1)}
            className={`px-2.5 py-1 bg-white hover:bg-gray-100 border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} disabled:opacity-40 inline-flex items-center gap-1`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>

          <div className="flex items-center gap-1.5">
            {story.steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStoryStep(idx)}
                aria-label={`Go to step ${idx + 1}`}
                className={`w-2.5 h-2.5 rounded-full border border-black transition-transform ${
                  idx === activeStoryStepIndex ? 'bg-lime-400 scale-125' : 'bg-gray-200 hover:bg-gray-300'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={activeStoryStepIndex >= total - 1}
            onClick={() => goToStoryStep(activeStoryStepIndex + 1)}
            className={`px-2.5 py-1 ${ACCENT} border-2 border-black rounded-lg text-xs font-bold ${SOFT_SHADOW} disabled:opacity-40 inline-flex items-center gap-1`}
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
