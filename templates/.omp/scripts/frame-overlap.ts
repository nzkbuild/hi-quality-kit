// Mechanical design check (METHOD §5 Design gate): text boxes that overlap each other or are cut by their frame.
// Run from the kit copy (`bun ~/hi-quality-kit/templates/.omp/scripts/frame-overlap.ts`): no project .omp exists at design time.
// Input: JSON `{ "frame": {w,h}, "boxes": [{id,x,y,w,h}] }` on stdin, one per frame. Boxes are the leaf text elements
// (a span inside a p is not compared with the p), relative to the frame: from the Doop node tree or, for static HTML,
// `getBoundingClientRect()` of each leaf text element minus the frame's own rect. Exit 1 lists each defect.
export type Box = { id: string; x: number; y: number; w: number; h: number };

// Sub-pixel rounding and 1px hairlines are not defects.
const TOLERANCE = 1;

/** One line per defect: a pair of boxes sharing area beyond the tolerance, or a box outside the frame. */
export const frameDefects = (
  frame: { w: number; h: number },
  boxes: Box[]
): string[] => {
  const clipped = boxes.flatMap((box) =>
    box.x < -TOLERANCE ||
    box.y < -TOLERANCE ||
    box.x + box.w > frame.w + TOLERANCE ||
    box.y + box.h > frame.h + TOLERANCE
      ? [`${box.id}: clipped by the frame`]
      : []
  );
  const overlaps = boxes.flatMap((a, at) =>
    boxes.slice(at + 1).flatMap((b) => {
      const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      return across > TOLERANCE && down > TOLERANCE
        ? [
            `${a.id} and ${b.id}: overlap by ${Math.round(across)}x${Math.round(down)}px`,
          ]
        : [];
    })
  );
  return [...clipped, ...overlaps];
};

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export type Frame = { w: number; h: number };
export type Input = { frame: Frame; boxes: Box[] };

/** What stdin may hold before the checks below; every field is untrusted. */
type Raw = {
  frame?: { w?: unknown; h?: unknown } | null;
  boxes?: Array<{
    id?: unknown;
    x?: unknown;
    y?: unknown;
    w?: unknown;
    h?: unknown;
  } | null>;
} | null;

/** Checks the parsed JSON by hand; throws on a shape the gate cannot read, so empty input never passes. */
const isRaw = (value: unknown): value is Raw => typeof value === "object";

export const parseInput = (input: unknown): Input => {
  const raw = isRaw(input) ? input : null;
  const w = raw?.frame?.w;
  const h = raw?.frame?.h;
  const boxes = raw?.boxes;
  if (!isNumber(w) || !isNumber(h)) {
    throw new Error("frame needs numeric w and h");
  }
  if (!Array.isArray(boxes) || boxes.length === 0) {
    throw new Error("boxes must hold at least one text box");
  }
  return {
    frame: { w, h },
    boxes: boxes.map((box) => {
      const { id, x, y, w: bw, h: bh } = box ?? {};
      if (
        typeof id !== "string" ||
        !isNumber(x) ||
        !isNumber(y) ||
        !isNumber(bw) ||
        !isNumber(bh) ||
        bw <= 0 ||
        bh <= 0
      ) {
        throw new Error(
          "each box needs a string id and numeric x, y and positive w, h"
        );
      }
      return { id, x, y, w: bw, h: bh };
    }),
  };
};

if (import.meta.main) {
  const input = parseInput(await Bun.stdin.json());
  const defects = frameDefects(input.frame, input.boxes);
  process.stdout.write(
    defects.length === 0 ? "ok\n" : `${defects.join("\n")}\n`
  );
  process.exitCode = defects.length === 0 ? 0 : 1;
}
