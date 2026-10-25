import { Laptop } from "@phosphor-icons/react";

export function SmallScreenNotice() {
  return <main className="flex h-full min-h-0 flex-col items-center justify-center gap-3 bg-paper text-muted"><Laptop size={48} weight="regular" aria-hidden="true" /><p className="m-0 font-sans text-[14px]">Open AnySics on a laptop or tablet.</p></main>;
}
