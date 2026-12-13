/** Why the order was not sent, above the button that sends it again. */
export function SubmitErrorNote({ text }: { text: string }) {
  return (
    <p role="alert" data-testid="submit-error" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-sm text-red-700">
      {text}
    </p>
  );
}
