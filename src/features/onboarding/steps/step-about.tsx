"use client";

// The four questions about the person, one per screen. The answers stay in the browser until the summary.
import { BEST_TIMES, countValues, DREAMS, HARD, KEEPS, MAX_VALUES, ownText, pickTime, setOwnText, STEP, toggleAnswer, VALUES, type About, type BestTime, type Step } from "../model";
import { BigText, CheckTile, CHIP, HINT, INPUT, onArrowKeys, OwnWords, RadioTile, StepHeading } from "./parts";

type Props = { about: About; onChange: (next: About) => void };
const MAX_OWN_CHARS = 60;

function Hard({ about, onChange }: Props) {
  return (
    <div className="flex flex-col gap-[18px]">
      <StepHeading question={1} title="Co Ci najczęściej staje na drodze?">
        Zaznacz wszystko, co pasuje. AI weźmie to pod uwagę, gdy będzie z Tobą planować.
      </StepHeading>
      <div role="group" aria-label="Co staje na drodze" className="grid grid-cols-2 gap-2.5">
        {HARD.map((answer) => (
          <CheckTile key={answer} checked={about.hard.includes(answer)} onToggle={() => onChange(toggleAnswer(about, "hard", answer))}>
            {answer}
          </CheckTile>
        ))}
      </div>
      <OwnWords label="Własnymi słowami" placeholder="np. Zaczynam pięć rzeczy naraz i żadnej nie kończę" value={ownText(about, "hardOwn")} onChange={(text) => onChange(setOwnText(about, "hardOwn", text))} />
    </div>
  );
}

function Dream({ about, onChange }: Props) {
  const dream = ownText(about, "dream");
  const setDream = (text: string) => onChange(setOwnText(about, "dream", text));
  return (
    <div className="flex flex-col gap-[18px]">
      <StepHeading question={2} title="O czym marzysz?">
        Wystarczy jedna rzecz, duża albo mała. Nie musisz mieć na nią planu.
      </StepHeading>
      <div className="flex flex-col gap-2">
        <BigText label="Marzenie" placeholder="np. Otworzyć małą pracownię ceramiki" value={dream} onChange={setDream} />
        <div role="group" aria-label="Przykłady" className="flex flex-wrap gap-1.5">
          {DREAMS.map((answer) => (
            <button key={answer} type="button" aria-pressed={dream === answer} className={CHIP} onClick={() => setDream(dream === answer ? "" : answer)}>
              {answer}
            </button>
          ))}
        </div>
      </div>
      <OwnWords label="Co by Ci to dało?" placeholder="np. Praca własnymi rękami zamiast przy komputerze" value={ownText(about, "why")} onChange={(text) => onChange(setOwnText(about, "why", text))} />
    </div>
  );
}

function Values({ about, onChange }: Props) {
  const count = countValues(about);
  const own = ownText(about, "valueOwn");
  return (
    <div className="flex flex-col gap-[18px]">
      <StepHeading question={3} title="Na czym Ci najbardziej zależy?">
        Wybierz do trzech. Gdy w planie zabraknie miejsca na wszystko, AI zacznie od nich.
      </StepHeading>
      <div role="group" aria-label="Na czym Ci zależy" className="grid grid-cols-2 gap-2.5">
        {VALUES.map((answer) => {
          const checked = about.values.includes(answer);
          return (
            <CheckTile key={answer} checked={checked} disabled={!checked && count >= MAX_VALUES} onToggle={() => onChange(toggleAnswer(about, "values", answer))}>
              {answer}
            </CheckTile>
          );
        })}
      </div>
      <input
        className={INPUT}
        aria-label="Własna odpowiedź"
        placeholder="Albo wpisz własne"
        maxLength={MAX_OWN_CHARS}
        disabled={own.trim() === "" && count >= MAX_VALUES}
        value={own}
        onChange={(e) => onChange(setOwnText(about, "valueOwn", e.target.value))}
      />
      <p role="status" className={HINT}>{`Wybrane: ${count} z ${MAX_VALUES}`}</p>
    </div>
  );
}

function Time({ about, onChange }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <StepHeading question={4} title="Kiedy najlepiej Ci się działa?">
        Na tę porę zaproponuję Ci rzeczy, na których Ci zależy.
      </StepHeading>
      <div role="radiogroup" aria-label="Najlepsza pora" onKeyDown={onArrowKeys} className="grid grid-cols-2 gap-2.5">
        {(Object.keys(BEST_TIMES) as BestTime[]).map((key, i) => (
          <RadioTile key={key} checked={about.time === key} inTabOrder={about.time === key || (!about.time && i === 0)} onSelect={() => onChange(pickTime(about, key))}>
            {BEST_TIMES[key].label}
          </RadioTile>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm leading-5 font-medium">
          Czego nie ruszać w planie?
          <small className="ml-1.5 text-[13px] font-normal text-[#6b6b73]">nieobowiązkowe</small>
        </span>
        <div role="group" aria-label="Czego nie ruszać" className="flex flex-wrap gap-1.5">
          {KEEPS.map((answer) => (
            <button key={answer} type="button" aria-pressed={about.keep.includes(answer)} className={CHIP} onClick={() => onChange(toggleAnswer(about, "keep", answer))}>
              {answer}
            </button>
          ))}
        </div>
      </div>
      <input
        className={INPUT}
        aria-label="Własna stała rzecz"
        placeholder="Albo wpisz własne, np. wtorkowe próby chóru"
        maxLength={MAX_OWN_CHARS}
        value={ownText(about, "keepOwn")}
        onChange={(e) => onChange(setOwnText(about, "keepOwn", e.target.value))}
      />
    </div>
  );
}

const QUESTIONS: Partial<Record<Step, (props: Props) => React.ReactNode>> = { [STEP.hard]: Hard, [STEP.dream]: Dream, [STEP.values]: Values, [STEP.time]: Time };

export function StepAbout({ step, ...props }: Props & { step: Step }) {
  const Question = QUESTIONS[step];
  return Question ? <Question {...props} /> : null;
}
