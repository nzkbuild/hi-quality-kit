// Mechanical design check (METHOD §5 Design gate): text boxes that overlap each other or are cut by their frame.
// Input: JSON `{ "frame": {w,h}, "boxes": [{id,x,y,w,h}] }` on stdin, one per frame; boxes are the text nodes'
// rectangles relative to the frame, from the Doop node tree or, for static HTML, `getBoundingClientRect()`
// of every text element minus the frame's own rect. Exit 1 lists each defect.
import { z } from "zod";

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

const Input = z.object({
  frame: z.object({ w: z.number(), h: z.number() }),
  boxes: z.array(
    z.object({
      id: z.string(),
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    })
  ),
});

if (import.meta.main) {
  const input = Input.parse(JSON.parse(await Bun.stdin.text()));
  const defects = frameDefects(input.frame, input.boxes);
  process.stdout.write(
    defects.length === 0 ? "ok\n" : `${defects.join("\n")}\n`
  );
  process.exitCode = defects.length === 0 ? 0 : 1;
}
