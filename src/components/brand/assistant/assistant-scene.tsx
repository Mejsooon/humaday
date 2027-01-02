"use client";

/* eslint-disable @next/next/no-img-element -- small layers of one drawing, which next/image would only wrap */
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import "./assistant-scene.css";
import bodyImage from "./body.webp";
import eyeImage from "./eye.webp";
import headImage from "./head.webp";

export type Pose = "watch" | "covered" | "peek" | "sleep" | "think" | "sad" | "letter" | "happy";

export type AssistantTarget = {
  color: string;
  // Outside the fields; in a field the assistant watches the text or closes its eyes
  pose?: Pose;
  // The form has an error, so the assistant ignores the fields and shakes its head once
  wrong?: boolean;
  // Every change is a nod
  nod?: string | number;
  // Turning true makes the assistant cheer for a moment
  joy?: boolean;
  // The background while a password is typed
  passwordColor?: string;
};

export const SCENE_COLORS = {
  yellow: "#FCE1A6",
  blue: "#CFE0EE",
  red: "#F4CBC6",
  purple: "#DCD3EF",
  peach: "#F8D2BC",
  green: "#CBE0BC",
  grey: "#D6DAE6",
  dusk: "#8D88B9",
  night: "#2C3157",
} as const;

const JOY_MS = 2500;
const IMAGE_RATIO = 1235 / 840;
// How much of the drawing hides behind the table or the window
const HIDDEN = 0.26;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));
const isDark = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11 < 120;
};

function replay(element: HTMLElement, name: string) {
  element.classList.remove("assistant-shake", "assistant-nod");
  // Without this read the browser joins both changes and the animation does not start again
  void element.offsetWidth;
  element.classList.add(name);
}

// Where the text in a field ends: the eyes look there
function textEnd(input: HTMLInputElement, pen: CanvasRenderingContext2D | null): [number, number] {
  const style = getComputedStyle(input);
  const box = input.getBoundingClientRect();
  if (pen) pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const text = pen?.measureText(input.value).width ?? 0;
  return [box.left + Math.min(box.width, parseFloat(style.paddingLeft) + text), box.top + box.height / 2];
}

// The painted assistant. It only watches: the fields of the nearest `data-account`, the mouse and `target`. It stands
// behind the `data-table` or `data-window` of the same panel. The mockups draw it with the same numbers (script `HL`).
export function AssistantScene({ target, className }: { target: AssistantTarget; className?: string }) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const figureRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef(target);
  // Only for the server HTML: later the loop sets the color, which also depends on the active field
  const [firstColor] = useState(target.color);
  useEffect(() => {
    targetRef.current = target;
  });

  useEffect(() => {
    const scene = sceneRef.current;
    const figure = figureRef.current;
    const panel = scene?.parentElement;
    if (!scene || !figure || !panel) return;
    const frame = panel.closest("[data-account]");
    const pen = document.createElement("canvas").getContext("2d");
    let request = 0;
    let mouse: [number, number] | null = null;
    let { nod, joy = false } = targetRef.current;
    let wrong = false;
    let joyUntil = 0;
    let drawn = "";
    let looked = "";

    function onPointerMove(e: PointerEvent) {
      if (e.pointerType !== "touch") mouse = [e.clientX, e.clientY];
    }

    function tick() {
      request = requestAnimationFrame(tick);
      const width = panel!.clientWidth;
      const height = panel!.clientHeight;
      const now = performance.now();
      const goal = targetRef.current;
      if (!!goal.joy !== joy) {
        joy = !!goal.joy;
        joyUntil = joy ? now + JOY_MS : 0;
      }
      if (goal.nod !== nod) {
        nod = goal.nod;
        replay(figure!, "assistant-nod");
      }
      if (!!goal.wrong !== wrong) {
        wrong = !!goal.wrong;
        if (wrong) replay(figure!, "assistant-shake");
      }

      const active = document.activeElement;
      const field = active instanceof HTMLInputElement && active.type !== "checkbox" && frame?.contains(active) ? active : null;
      const password = field && !wrong && field.closest("[data-password]");
      let pose = goal.pose ?? "watch";
      if (field && !wrong) pose = !password ? "watch" : field.type === "text" ? "peek" : "covered";
      let color: string = (password && goal.passwordColor) || goal.color;
      if (now < joyUntil) {
        pose = "happy";
        color = SCENE_COLORS.green;
      }

      const appWindow = panel!.querySelector<HTMLElement>("[data-window]");
      const table = panel!.querySelector<HTMLElement>("[data-table]");
      const covered = appWindow ? height - appWindow.offsetTop : (table?.offsetHeight ?? 0);
      const size = Math.max(0, Math.round(Math.min(width * 0.76, (height - covered - (appWindow ? 28 : 64)) / 1.088, 620)));
      const bottom = Math.round(covered - size * IMAGE_RATIO * HIDDEN);
      const key = [pose, color, size, bottom].join();
      if (key !== drawn) {
        drawn = key;
        figure!.dataset.pose = pose;
        scene!.style.backgroundColor = color;
        scene!.classList.toggle("assistant-dark", isDark(color));
        figure!.style.setProperty("--size", `${size}px`);
        figure!.style.setProperty("--bottom", `${bottom}px`);
      }
      // Hidden in a narrow window
      if (!size || (pose !== "watch" && pose !== "peek")) return;

      const point = field ? textEnd(field, pen) : mouse;
      let [x, y] = [-0.45, 0.25];
      if (point) {
        const box = scene!.getBoundingClientRect();
        x = clamp((point[0] - box.left - width / 2) / (width * (field ? 0.95 : 0.7)));
        y = clamp((point[1] - (box.bottom - bottom - size * IMAGE_RATIO * 0.69)) / (height * 0.42));
      }
      const look = `${x.toFixed(2)},${y.toFixed(2)}`;
      if (look === looked) return;
      looked = look;
      figure!.style.setProperty("--look-x", x.toFixed(2));
      figure!.style.setProperty("--look-y", y.toFixed(2));
    }

    addEventListener("pointermove", onPointerMove);
    tick();
    return () => {
      cancelAnimationFrame(request);
      removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  return (
    <div ref={sceneRef} aria-hidden="true" data-assistant="" className={cn("assistant-scene", className)} style={{ backgroundColor: firstColor }}>
      <div ref={figureRef} className="assistant-figure">
        <div className="assistant-jump">
          <img className="assistant-layer" src={bodyImage.src} alt="" />
          <div className="assistant-tilt">
            <div className="assistant-head">
              <img className="assistant-layer" src={headImage.src} alt="" />
              <div className="assistant-eye">
                <img src={eyeImage.src} alt="" />
              </div>
              <div className="assistant-eye">
                <img src={eyeImage.src} alt="" />
              </div>
              <svg className="assistant-lids" viewBox="0 0 129 20">
                <path d="M5 5Q19 15 34 5" />
                <path d="M95 5Q110 15 124 5" />
              </svg>
            </div>
          </div>
        </div>
        <svg className="assistant-snore" viewBox="0 0 120 110">
          <path pathLength="1" d="M6,79L26,76.4L7.2,98.4L27.2,96" />
          <path pathLength="1" d="M38,45L64,43.92L39.56,72.52L65.56,69.4" />
          <path pathLength="1" d="M76,7L110,3.28L78.04,40.68L112.04,36.6" />
        </svg>
        <svg className="assistant-letter" viewBox="0 0 120 90">
          <path fill="#fff" d="M24 17C52 14 84 13 112 11C114 32 115 52 113 74C86 77 56 78 29 80C26 60 25 38 24 17Z" />
          <path d="M25 18C42 32 56 42 69 48C83 38 97 26 111 12M2 34C7 33 11 33 15 32M0 52C6 51 11 51 17 50M6 69C10 68 14 68 18 67" />
        </svg>
      </div>
    </div>
  );
}

// The white table with a hand-drawn edge: the assistant stands behind it
export function AssistantTable({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div data-table="" className={cn("assistant-table", className)}>
      {children}
    </div>
  );
}
