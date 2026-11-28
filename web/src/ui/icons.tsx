// One stroke icon set (DESIGN.md §5): 24-unit grid, 1.8 px strokes, rounded joins, drawn here, no icon font.
import type { ReactNode, SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number; label?: string };

function Icon({ size = 24, label, children, strokeWidth = 1.8, ...rest }: P & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} {...rest}>
      {children}
    </svg>
  );
}

export const Tick = (p: P) => <Icon strokeWidth={2.6} {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const Person = (p: P) => <Icon {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></Icon>;
export const Calendar = (p: P) => <Icon {...p}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></Icon>;
export const Home = (p: P) => <Icon {...p}><path d="M3 20h18M5 20V10l7-5 7 5v10M10 20v-5h4v5" /></Icon>;
export const Heart = (p: P) => <Icon {...p}><path d="M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z" /></Icon>;
export const Doc = (p: P) => <Icon {...p}><path d="M4 21V5a2 2 0 012-2h8l6 6v12M14 3v6h6M8 13h8M8 17h5" /></Icon>;
export const Ticket = (p: P) => <Icon {...p}><path d="M4 7h16v4a2 2 0 000 4v4H4v-4a2 2 0 000-4z" /></Icon>;
export const Globe = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" /></Icon>;
export const Mic = (p: P) => <Icon strokeWidth={2} {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Icon>;
export const SpeakerIc = (p: P) => <Icon strokeWidth={2} {...p}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16.5 9.5a3.5 3.5 0 010 5" /></Icon>;
export const Keyboard = (p: P) => <Icon {...p}><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></Icon>;
export const Qr = (p: P) => <Icon {...p}><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M18 14h2v2M14 18h2v2M18 20h2" /></Icon>;
export const Clerk = (p: P) => <Icon {...p}><circle cx="12" cy="7" r="3.5" /><path d="M5 21v-1a7 7 0 0114 0v1" /></Icon>;
export const Alert = (p: P) => <Icon strokeWidth={2.2} {...p}><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5M12 18h.01" /></Icon>;
export const Printer = (p: P) => <Icon {...p}><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" /></Icon>;
export const Board = (p: P) => <Icon {...p}><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M7 9h4M7 12h6" /></Icon>;
export const Chart = (p: P) => <Icon {...p}><path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" /></Icon>;
export const Back = (p: P) => <Icon strokeWidth={2.2} {...p}><path d="M15 5l-7 7 7 7" /></Icon>;
export const Phone = (p: P) => <Icon {...p}><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></Icon>;
export const Close = (p: P) => <Icon strokeWidth={2.2} {...p}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const Play = (p: P) => <Icon strokeWidth={2} {...p}><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" /></Icon>;
export const Mute = (p: P) => <Icon strokeWidth={2} {...p}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></Icon>;
