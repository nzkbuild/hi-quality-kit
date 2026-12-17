import { describe, expect, test } from "bun:test";

import {
  frameDefects,
  parseInput,
} from "../templates/.omp/scripts/frame-overlap";

const frame = { w: 390, h: 800 };

describe("frameDefects", () => {
  test("boxes that only touch or sit apart pass", () => {
    expect(
      frameDefects(frame, [
        { id: "title", x: 16, y: 16, w: 200, h: 24 },
        { id: "body", x: 16, y: 40, w: 358, h: 60 },
      ])
    ).toEqual([]);
  });
  test("two text boxes that share area are reported with both ids", () => {
    const [found] = frameDefects(frame, [
      { id: "title", x: 16, y: 16, w: 200, h: 30 },
      { id: "body", x: 16, y: 40, w: 358, h: 60 },
    ]);
    expect(found).toContain("title");
    expect(found).toContain("body");
    expect(found).toContain("overlap");
  });
  test("a box cut by the frame edge is reported", () => {
    const [found] = frameDefects(frame, [
      { id: "cta", x: 300, y: 20, w: 120, h: 40 },
    ]);
    expect(found).toContain("cta");
    expect(found).toContain("clipped");
  });
  test("1px of rounding is tolerated", () => {
    expect(
      frameDefects(frame, [
        { id: "a", x: 0, y: 0, w: 391, h: 20 },
        { id: "b", x: 0, y: 19.5, w: 100, h: 20 },
      ])
    ).toEqual([]);
  });
});

describe("parseInput", () => {
  test("empty boxes and a malformed box fail instead of passing", () => {
    expect(() => parseInput({ frame, boxes: [] })).toThrow();
    expect(() => parseInput({ frame, boxes: [{ id: "a", x: 1 }] })).toThrow();
    expect(() => parseInput(null)).toThrow();
    for (const [w, h] of [
      [0, 10],
      [10, 0],
      [-5, 10],
      [10, -5],
    ]) {
      expect(() =>
        parseInput({ frame, boxes: [{ id: "a", x: 0, y: 0, w, h }] })
      ).toThrow();
    }
  });
  test("a well-formed input parses", () => {
    const boxes = [{ id: "a", x: 0, y: 0, w: 10, h: 10 }];
    expect(parseInput({ frame, boxes }).boxes).toEqual(boxes);
  });
});
