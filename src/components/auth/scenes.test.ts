import { describe, expect, it } from "vitest";

import { codeScene, loginScene, registerScene } from "./scenes";

describe("the assistant follows the form", () => {
  it("gets lighter and nods with every met condition of the registration", () => {
    const scenes = [0, 1, 2, 3, 4].map((n) => registerScene([0, 1, 2, 3].map((i) => i < n)).assistant);
    expect(new Set(scenes.map((s) => s.color)).size).toBe(5);
    expect(scenes.map((s) => s.nod)).toEqual([0, 1, 2, 3, 4]);
    expect(scenes.map((s) => s.pose)).toEqual(["sleep", "watch", "watch", "watch", "watch"]);
  });

  it("sleeps while the lock counts down", () => {
    const [start, middle, end] = [300, 150, 1].map((left) => loginScene({ left, total: 300 }).assistant);
    expect([start, middle, end].map((s) => s.pose)).toEqual(["sleep", "sleep", "sleep"]);
    expect(new Set([start.color, middle.color, end.color]).size).toBe(3);
    // A clock set back must not leave the list of colors
    expect(loginScene({ left: 400, total: 300 }).assistant.color).toBe(start.color);
  });

  it("marks an error, so that the assistant stops following the fields", () => {
    expect(loginScene({ error: true }).assistant).toMatchObject({ wrong: true, pose: "sad" });
    expect(codeScene({ code: "482999", error: "bad" }).assistant).toMatchObject({ wrong: true, pose: "sad" });
    expect(loginScene().assistant.wrong).toBeFalsy();
  });
});
