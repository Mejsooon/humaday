export type ActionResult =
  | { ok: true; id?: string }
  | { ok: false; message: string };
