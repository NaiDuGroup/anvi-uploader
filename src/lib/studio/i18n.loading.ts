import { defineStudioStrings } from "./i18n";

/** Code of the editor (or of its 3D view) that does not arrive: said instead of a spinner for ever. */
export const loadingT = defineStudioStrings({
  ro: {
    slow: "Editorul se încarcă mai greu decât de obicei. Verifică internetul și încearcă din nou.",
    slow3d: "Vizualizarea 3D se încarcă mai greu decât de obicei. Verifică internetul și încearcă din nou.",
    retry: "Încearcă din nou",
    retrying: "Încercăm din nou…",
    still: "Tot nu s-a încărcat. Poți redeschide pagina.",
    reload: "Redeschide pagina",
    keepsModel: "Modelul ales rămâne.",
    losesNothing: "Nu pierzi nimic.",
    losesFile: "Fișierul va trebui încărcat din nou.",
    keepsDesign: "Designul început rămâne salvat în acest browser.",
    losesOrder: "Designul și datele comenzii vor trebui completate din nou.",
  },
  ru: {
    slow: "Редактор загружается дольше обычного. Проверьте интернет и попробуйте ещё раз.",
    slow3d: "3D-вид загружается дольше обычного. Проверьте интернет и попробуйте ещё раз.",
    retry: "Обновить",
    retrying: "Пробуем ещё раз…",
    still: "Всё ещё не загрузилось. Можно открыть страницу заново.",
    reload: "Открыть страницу заново",
    keepsModel: "Выбранная модель сохранится.",
    losesNothing: "Ничего не потеряется.",
    losesFile: "Файл нужно будет загрузить ещё раз.",
    keepsDesign: "Начатый дизайн сохранён в этом браузере.",
    losesOrder: "Дизайн и данные заказа придётся заполнить заново.",
  },
  en: {
    slow: "The editor is taking longer than usual to load. Check your internet and try again.",
    slow3d: "The 3D view is taking longer than usual to load. Check your internet and try again.",
    retry: "Try again",
    retrying: "Trying again…",
    still: "It still hasn't loaded. You can reopen the page.",
    reload: "Reopen the page",
    keepsModel: "The model you chose is kept.",
    losesNothing: "Nothing will be lost.",
    losesFile: "The file will have to be uploaded again.",
    keepsDesign: "The design you started is saved in this browser.",
    losesOrder: "The design and the order details will have to be filled in again.",
  },
});
