"use client";

import { useState } from "react";
import { SubmitIds } from "@/lib/orderSubmit/submitIds";

/** `submitId` of the order form, see `SubmitIds`: `for(content)` before sending, `clear()` once the order is placed. */
export function useSubmitIds(): SubmitIds {
  const [ids] = useState(() => new SubmitIds());
  return ids;
}
