import type { ReactNode } from "react";

/** 小开关钮（原版 Screen 的 Chip，换成手机尺寸）。 */
export function Chip(props: {
  on?: boolean;
  toggle?: boolean;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const toggle = props.toggle ?? true;
  return (
    <button
      type="button"
      className={`chip${props.on ? " on" : ""}${props.className ? ` ${props.className}` : ""}`}
      aria-pressed={toggle ? !!props.on : undefined}
      aria-label={props.ariaLabel}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
