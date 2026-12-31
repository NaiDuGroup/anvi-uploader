import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { invalid, labErrorResponse } from "@/lib/photoLab/labApi";
import { isEmailAddress, parseEmailCopies } from "@/lib/photoLab/labEmail";
import { labSettings } from "@/lib/photoLab/shipments";
import { prisma } from "@/lib/prisma";
import { isSuperAdmin } from "@/lib/roles";

const schema = z.object({
  /** Empty = not set: nothing can be sent. */
  email: z.string().trim().max(200).refine((v) => v === "" || isEmailAddress(v)),
  /** Comma separated, as typed; empty = no copies. */
  emailCopies: z.string().max(2000),
  subject: z.string().trim().max(150),
  message: z.string().trim().max(2000),
});

async function owner() {
  const user = await getSessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isSuperAdmin(user.role)) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}

export async function GET() {
  const auth = await owner();
  if ("response" in auth) return auth.response;
  return NextResponse.json(await labSettings());
}

export async function PUT(request: NextRequest) {
  const auth = await owner();
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  const copies = parseEmailCopies(parsed.data.emailCopies, parsed.data.email);
  if (!copies.ok) return NextResponse.json(copies, { status: 400 });
  try {
    const data = {
      email: parsed.data.email || null,
      emailCopies: copies.list,
      subject: parsed.data.subject || null,
      message: parsed.data.message || null,
      updatedById: auth.user.id,
    };
    await prisma.photoLabSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
    return NextResponse.json(await labSettings());
  } catch (error) {
    return labErrorResponse(error, "settings");
  }
}
