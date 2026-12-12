import { redirect } from "next/navigation";

/**
 * Cabinet self-registration is closed: cabinet accounts are created by the
 * studio («Создать кабинет» in Клиенты). Old links land on the login page.
 */
export default function CabinetRegisterPage(): never {
  redirect("/cabinet/login");
}
