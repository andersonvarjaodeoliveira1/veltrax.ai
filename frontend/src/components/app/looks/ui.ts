// Classes repetidas da tela Looks (mesmo visual das outras telas de administrador do app).
export const card = "rounded-[18px] border border-white/10 bg-[#1a191d]";
export const field = "min-w-0 w-full rounded-[10px] border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus-visible:border-white/40";
export const quiet = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-white/15 px-4 text-sm text-white/80 disabled:opacity-50";
export const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-[#7B3FE4] px-5 text-sm font-semibold text-white disabled:opacity-50";
export const chip = (on: boolean) => `min-h-10 rounded-full px-4 text-sm ${on ? "bg-white/10 text-white ring-1 ring-inset ring-white/20" : "text-white/60"}`;
export const label = "text-xs font-medium text-white/70";
