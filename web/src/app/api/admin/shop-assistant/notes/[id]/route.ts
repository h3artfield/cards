import type { NextRequest } from "next/server";
import { runNotesRequest } from "../shared";

type RouteContext = { params: Promise<{ id: string }> };

/** Changes a note. Owner only. Body: `{ text, topic }`. */
export async function PATCH(req: NextRequest, context: RouteContext) {
  return runNotesRequest(req, "edit", (await context.params).id);
}

/** Removes a note. Owner only. */
export async function DELETE(req: NextRequest, context: RouteContext) {
  return runNotesRequest(req, "delete", (await context.params).id);
}
