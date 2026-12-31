import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useOptimisticState } from "./use-optimistic-state";

type State = { items: string[] };
const setup = (server: State) =>
  renderHook(({ data }) => useOptimisticState(data, (state: State, item: string): State => ({ items: [...state.items, item] })), { initialProps: { data: server } });

it("a saved change stays until the next server data brings it, and is not applied twice", () => {
  const { result, rerender } = setup({ items: ["a"] });
  let settle!: (saved: boolean) => void;
  act(() => void (settle = result.current[1]("b")));
  expect(result.current[0].items).toEqual(["a", "b"]);
  act(() => settle(true));
  expect(result.current[0].items).toEqual(["a", "b"]);
  rerender({ data: { items: ["a", "b"] } });
  expect(result.current[0].items).toEqual(["a", "b"]);
});

it("a failed change disappears without touching an identical one still being saved", () => {
  const { result } = setup({ items: [] });
  const settles: ((saved: boolean) => void)[] = [];
  act(() => void settles.push(result.current[1]("x"), result.current[1]("x")));
  act(() => settles[0](false));
  expect(result.current[0].items).toEqual(["x"]);
});

it("the data of an earlier save does not hide a change that is still being saved or was just saved", () => {
  const { result, rerender } = setup({ items: [] });
  const settles: ((saved: boolean) => void)[] = [];
  act(() => void settles.push(result.current[1]("a"), result.current[1]("b")));
  act(() => settles[0](true));
  rerender({ data: { items: ["a"] } });
  expect(result.current[0].items).toEqual(["a", "b"]);
  act(() => settles[1](true));
  expect(result.current[0].items).toEqual(["a", "b"]);
});
