/** One line to add something: Enter saves it. */
export function AddLine({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  return (
    <form
      className="rounded-xl border border-dashed p-2 focus-within:border-foreground/30"
      onSubmit={(e) => {
        e.preventDefault();
        const input = e.currentTarget.elements.namedItem('text') as HTMLInputElement;
        const text = input.value.trim();
        if (!text) return;
        onAdd(text);
        input.value = '';
      }}
    >
      <input name="text" placeholder={placeholder} aria-label={placeholder} maxLength={120} autoComplete="off" enterKeyHint="done" className="w-full bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground md:text-sm" />
    </form>
  );
}
