"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { APP_NAME } from "@/lib/brand";
import { AskBubble, type Opened } from "./ask-bubble";
import { claudeHref, claudeText, MAX_CLAUDE_CHARS } from "./claude-link";
import { suggestionsFor } from "./suggestions";

const CONNECTIONS = "/ustawienia/polaczenia";
// As in the mockup: the usual heights of the bubble
const ASK_HEIGHT = 324;
const NOTE_HEIGHT = 216;
export const FOOT = "flex justify-end gap-2 rounded-b-xl border-t border-border bg-[#fafaf9] px-3.5 py-2.5";
const NOTE = "m-0 text-[12.5px] leading-[19px] text-[#6b6b73]";

export function Note({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5 p-3.5">
      <b className="text-sm font-medium">{title}</b>
      <p className="m-0 text-[13px] leading-[19px] text-[#52525b]">{text}</p>
    </div>
  );
}

// The bubble only puts the question together and opens Claude; the answer comes there. The parent gives it a key of the
// place, so every place starts with its own question.
export function AskInClaude({ opened, connected, onClose }: { opened: Opened; connected: boolean; onClose: () => void }) {
  const { kind, about } = opened;
  const suggestions = suggestionsFor(kind);
  const [question, setQuestion] = useState(suggestions[0]);
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const againRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    (sent ? againRef : fieldRef).current?.focus({ preventScroll: true });
  }, [sent]);

  const text = claudeText(question, about);
  const isEmpty = question.trim() === "";

  function write(value: string) {
    setQuestion(value);
    setCopied(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error("Nie udało się skopiować pytania. Zaznacz je i skopiuj ręcznie.");
    }
  }

  if (!connected)
    return (
      <AskBubble opened={opened} height={NOTE_HEIGHT} onClose={onClose}>
        <Note title="Najpierw połącz Claude" text="Wtedy odpowie na pytania o Twój plan i zmieni go na Twoją prośbę. Zrobisz to raz i wybierzesz, co Claude czyta i zmienia." />
        <div className={FOOT}>
          <Button asChild>
            <Link href={CONNECTIONS}>Połącz Claude</Link>
          </Button>
        </div>
      </AskBubble>
    );

  if (sent)
    return (
      <AskBubble opened={opened} height={NOTE_HEIGHT} onClose={onClose}>
        <div role="status">
          <Note title="Pytanie czeka w Claude" text="Wyślij je tam, tam też przeczytasz odpowiedź. Gdy Claude coś zmieni, zobaczysz to w planie, a cofniesz w Połączeniach." />
        </div>
        <div className={FOOT}>
          <Button asChild variant="outline">
            <Link href={CONNECTIONS}>Ostatnie zmiany</Link>
          </Button>
          <Button asChild variant="outline">
            <a ref={againRef} href={claudeHref(text)} target="_blank" rel="noreferrer">
              Otwórz jeszcze raz
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          </Button>
        </div>
      </AskBubble>
    );

  return (
    <AskBubble opened={opened} height={ASK_HEIGHT} onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
        <Textarea
          ref={fieldRef}
          rows={2}
          aria-label="Pytanie albo prośba"
          placeholder="O co zapytać albo co zmienić?"
          maxLength={MAX_CLAUDE_CHARS}
          value={question}
          onChange={(e) => write(e.target.value)}
          className="max-h-[120px] min-h-[60px] flex-none resize-none rounded-xl px-3 py-2.5 text-sm leading-5 md:text-sm"
        />
        <div role="group" aria-label="Podpowiedzi" className="flex flex-wrap gap-1.5">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => {
                write(suggestion);
                fieldRef.current?.focus();
              }}
              className="h-[30px] cursor-pointer rounded-full border border-input bg-white px-3 text-left text-[13px] text-[#3f3f46] shadow-[0_1px_2px_rgba(0,0,0,.04)] outline-none hover:bg-[#f6f6f4] focus-visible:shadow-focus"
            >
              {suggestion}
            </button>
          ))}
        </div>
        <p className={NOTE}>
          {kind === "section"
            ? `Do pytania dołączymy nazwę tej sekcji, żeby Claude wiedział, co przeczytać w ${APP_NAME}.`
            : `Do pytania dołączymy nazwę${about.ref ? " i numer" : ""} tej rzeczy, żeby Claude znalazł ją w ${APP_NAME}.`}{" "}
          Wysyłasz je w Claude.
        </p>
      </div>
      <div className={FOOT}>
        <Button type="button" variant="outline" disabled={isEmpty} onClick={() => void copy()}>
          {copied ? "Skopiowane" : "Kopiuj pytanie"}
        </Button>
        {isEmpty ? (
          <Button type="button" disabled>
            Otwórz w Claude
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </Button>
        ) : (
          <Button asChild>
            <a href={claudeHref(text)} target="_blank" rel="noreferrer" onClick={() => setSent(true)}>
              Otwórz w Claude
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          </Button>
        )}
      </div>
    </AskBubble>
  );
}
