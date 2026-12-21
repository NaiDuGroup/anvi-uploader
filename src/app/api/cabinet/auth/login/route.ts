import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import {
  CUSTOMER_SESSION_COOKIE,
  createSession,
  verifyPassword,
} from "@/lib/auth";
import { cabinetLoginSchema } from "@/lib/validations";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { phoneAccountVariants } from "@/lib/phoneNormalize";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { phone, password } = cabinetLoginSchema.parse(body);

    const phoneNorm = normalizedPhoneForDb(phone);
    if (!phoneNorm) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    // The same number in any form (069…, 69…, +373…) opens the account. The
    // variants start with the digits as typed, so an exact match wins should
    // two accounts keep one number in different forms.
    const variants = phoneAccountVariants(phone);
    const accounts = await prisma.user.findMany({
      where: { phoneNormalized: { in: variants }, role: "customer" },
    });
    const user = accounts
      .sort((a, b) => variants.indexOf(a.phoneNormalized!) - variants.indexOf(b.phoneNormalized!))
      .find((u) => verifyPassword(password, u.password));

    if (!user) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    const token = await createSession(user.id);

    const cookieStore = await cookies();
    cookieStore.set(CUSTOMER_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });

    return NextResponse.json({
      id: user.id,
      name: user.name,
      displayName: user.displayName,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    console.error("Cabinet login error:", error);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
