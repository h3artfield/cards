import type { NextRequest } from "next/server";
import { runNotesRequest } from "./shared";

/** What the assistant knows about the store: the owner's notes. Any signed-in staff member can read them. */
export async function GET(req: NextRequest) {
  return runNotesRequest(req, "list");
}

/** Adds a note. Owner only. Body: `{ text, topic }`. */
export async function POST(req: NextRequest) {
  return runNotesRequest(req, "add");
}
