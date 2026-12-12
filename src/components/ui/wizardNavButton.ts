/**
 * Back / Next buttons of the public mug, notebook and pen wizards. They sit
 * two to a row with `flex-1`. On phones the `lg` button's `px-8` and
 * `whitespace-nowrap` made a long label («Confirmă designul ›», «Подтвердить
 * макет ›») wider than its half of the card, so it stuck out past the card's
 * right edge. Below `sm` the button may shrink, uses less padding and lets the
 * label wrap to a second line; below 360 px (iPhone SE) the side padding
 * drops further and the text is 13 px so «Подтвердить» keeps air at its
 * edges (`!` because `max-sm:` rules come later in the CSS). From `sm` up it
 * looks exactly as before.
 */
export const WIZARD_NAV_BUTTON_CLASS =
  "flex-1 h-auto min-h-10 max-sm:min-w-0 max-sm:px-3 max-sm:gap-1 max-[359px]:px-1.5! max-[359px]:gap-0.5! max-[359px]:text-[13px]! max-sm:py-2 max-sm:whitespace-normal max-sm:leading-tight max-sm:text-center [&_svg]:shrink-0";
