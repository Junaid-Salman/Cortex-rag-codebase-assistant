/**
 * Shared `<svg>` shell for the Figma icons: 24 x 24 viewBox, no fill. Decorative by default (`aria-hidden`); pass
 * `title` when the icon is the only label of a control and it gets an accessible name.
 * @param {{ size?: number, title?: string, children: import("react").ReactNode } & import("react").SVGProps<SVGSVGElement>} props
 */
export default function Icon({ size = 16, title, children, ...rest }) {
  const label = title ? { role: "img", "aria-label": title } : { "aria-hidden": "true", focusable: "false" };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...label}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}
