import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { deleteProgramFile, getProgramFile, getProgramFileMeta, programFileResponse, saveProgramFile } from "@/lib/models/guest-page";
import { PROGRAM_FILE_MAX_BYTES, PROGRAM_FILE_TYPES } from "@/lib/guest-page";

/** The planner's own view of the uploaded program file (any event member). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "viewer");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const file = await getProgramFile(params.id);
  if (!file) return NextResponse.json({ error: "No program file has been uploaded." }, { status: 404 });
  return programFileResponse(file);
}

/** Upload (or replace) the program file: multipart form-data, field "file". PDF or image, ≤ 4 MB. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "admin");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
  if (!PROGRAM_FILE_TYPES[file.type]) return NextResponse.json({ error: "Upload a PDF or an image (PNG, JPEG or WebP)." }, { status: 400 });
  if (file.size > PROGRAM_FILE_MAX_BYTES) return NextResponse.json({ error: "That file is over 4 MB. Try compressing it or exporting a smaller PDF." }, { status: 400 });
  if (file.size === 0) return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  const name = (file.name || "program").slice(0, 200);
  await saveProgramFile(params.id, { name, type: file.type, data: Buffer.from(await file.arrayBuffer()) }, access.user.email);
  await logAudit(params.id, access.user.email, "guest_page.program_file_uploaded", name);
  return NextResponse.json({ file: await getProgramFileMeta(params.id) });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "admin");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  await deleteProgramFile(params.id);
  await logAudit(params.id, access.user.email, "guest_page.program_file_removed", "");
  return NextResponse.json({ ok: true });
}
