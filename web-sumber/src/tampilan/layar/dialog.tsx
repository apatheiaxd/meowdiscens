import { useEffect, useId, useRef } from 'preact/hooks';

/** Kotak dialog bawaan peramban: fokus terkurung di dalamnya, Escape menutup, dan fokus kembali ke tombol pembukanya. */
export function Dialog({ judul, onTutup, bawah, children }: { judul: string; onTutup: () => void; bawah?: boolean; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      class={bawah ? 'dialog dialog-bawah' : 'dialog'}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onTutup();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onTutup();
      }}
    >
      <div class="dialog-isi">
        <div class="dialog-kepala">
          <h2 id={id}>{judul}</h2>
          <button type="button" class="tombol-ikon" aria-label="Tutup" onClick={onTutup}>×</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
