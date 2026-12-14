"use client";

import { useState } from "react";
import { CheckCircle, Clock, Copy } from "lucide-react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Button } from "@/components/ui/button";
import { OrderSuccessContact } from "@/components/upload/OrderSuccessContact";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { walkInText } from "@/lib/walkIn/walkInText";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «Заказ отправлен»: the number, the tracking link, the studio's contacts. */
export function WalkInSuccess({ order, contactInfo }: { order: { orderNumber: number; publicToken: string }; contactInfo?: OrderContactInfo }) {
  const { t: shared, locale } = useLanguageStore();
  const t = walkInText(shared, locale);
  const [copied, setCopied] = useState(false);
  const number: string = String(order.orderNumber).padStart(4, "0");
  return (
    <div className="min-h-dvh bg-gray-50 flex items-center justify-center px-4 py-4">
      <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md w-full text-center text-gray-900">
        <div className="flex justify-end mb-4">
          <LanguageSwitcher />
        </div>
        <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{t.success.title}</h1>
        <p className="text-gray-600 mb-6">{t.success.message}</p>
        <div className="bg-gray-50 rounded-lg p-4 mb-4">
          <p className="text-sm text-gray-500 mb-1">{t.common.orderId}</p>
          <p className="text-2xl font-bold text-gray-900">#{number}</p>
        </div>
        <Button
          onClick={() => {
            void navigator.clipboard.writeText(`${window.location.origin}/track/${order.publicToken}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="h-auto min-h-11 w-full px-4 py-2 whitespace-normal"
          size="lg"
        >
          {copied ? (
            <>
              <CheckCircle className="w-4 h-4" /> {t.common.copied}
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" /> {t.success.copyLink}
            </>
          )}
        </Button>
        <a href={`/track/${order.publicToken}`} className="block mt-4 text-sm text-gold hover:underline">
          {t.success.viewStatus}
        </a>
        <OrderSuccessContact orderNumber={number} publicToken={order.publicToken} info={contactInfo} texts={t.success.contact} />
        <div className="mt-6 flex items-center gap-2 justify-center text-xs text-gray-400">
          <Clock className="w-3.5 h-3.5" />
          <span>{t.privacy.successReminder}</span>
        </div>
      </div>
    </div>
  );
}
