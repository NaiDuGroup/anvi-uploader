import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import {
  CUSTOMER_SESSION_COOKIE,
  createSession,
  hashPassword,
} from "@/lib/auth";
import { cabinetRegisterSchema } from "@/lib/validations";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { findRegisterClient, findUserByPhone } from "@/lib/clientDuplicatesServer";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const data = cabinetRegisterSchema.parse(body);

    const phoneNorm = normalizedPhoneForDb(data.phone);
    if (!phoneNorm) {
      return NextResponse.json(
        { error: "Validation failed", details: { fieldErrors: { phone: ["phone_required"] } } },
        { status: 400 },
      );
    }

    const personName = data.personName?.trim() || null;
    const companyName = data.companyName?.trim() || null;
    const companyIdno = data.companyIdno?.trim() || null;
    const email = data.email?.trim() || null;

    // 1. If a User with this phone already exists (any format: «+37361199436» =
    //    «061199436»), registration is blocked — the account is already on file.
    //    We never reuse passwords silently.
    if (await findUserByPhone(phoneNorm)) {
      return NextResponse.json(
        { error: "An account with this phone already exists" },
        { status: 409 },
      );
    }

    // 2. Attach to an existing StudioCustomer — same keys as the admin duplicate
    //    check (IDNO, phone local part) — so returning customers and dealers
    //    self-onboard onto the portal without a duplicate card. The phone proves
    //    ownership: a card found by IDNO alone is refused (the studio links it).
    //    Fall back to creating a fresh StudioCustomer otherwise.
    const decision = await findRegisterClient({
      kind: data.kind,
      phoneNormalized: phoneNorm,
      companyIdno,
    });
    if (decision.action === "idno_conflict") {
      return NextResponse.json(
        { error: "client_exists_contact_studio" },
        { status: 409 },
      );
    }
    const studioCustomer = decision.action === "link" ? decision.client : null;

    const result = await prisma.$transaction(async (tx) => {
      let scId: string;
      if (studioCustomer) {
        // Don't allow hijacking an existing card that already has a portal account.
        if (
          await tx.user.findUnique({
            where: { studioCustomerId: studioCustomer.id },
          })
        ) {
          throw new Error("PORTAL_ACCOUNT_EXISTS");
        }
        // The studio's card stays as curated (kind, names, IDNO, dealer flag):
        // only an empty phone / e-mail is filled in.
        if (!studioCustomer.phoneNormalized || (!studioCustomer.email && email)) {
          await tx.studioCustomer.update({
            where: { id: studioCustomer.id },
            data: {
              ...(studioCustomer.phoneNormalized ? {} : { phone: data.phone, phoneNormalized: phoneNorm }),
              ...(!studioCustomer.email && email ? { email } : {}),
            },
          });
        }
        scId = studioCustomer.id;
      } else {
        const created = await tx.studioCustomer.create({
          data: {
            kind: data.kind,
            phone: data.phone,
            phoneNormalized: phoneNorm,
            personName,
            companyName,
            companyIdno,
            email,
          },
        });
        scId = created.id;
      }

      const userName = personName || companyName || data.phone;
      const user = await tx.user.create({
        data: {
          name: userName,
          displayName: personName || companyName || null,
          role: "customer",
          password: hashPassword(data.password),
          phoneNormalized: phoneNorm,
          studioCustomerId: scId,
        },
      });
      return { user, studioCustomerId: scId };
    });

    const token = await createSession(result.user.id);

    const cookieStore = await cookies();
    cookieStore.set(CUSTOMER_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });

    return NextResponse.json(
      {
        id: result.user.id,
        name: result.user.name,
        displayName: result.user.displayName,
        studioCustomerId: result.studioCustomerId,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message === "PORTAL_ACCOUNT_EXISTS") {
      return NextResponse.json(
        { error: "An account with this phone already exists" },
        { status: 409 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { error: "An account with this phone already exists" },
        { status: 409 },
      );
    }
    console.error("Cabinet register error:", error);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
