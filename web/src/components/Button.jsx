import styles from "./Button.module.css";

/**
 * Figma button: 37 px high, icon 16 + 8 gap. Variants: primary, secondary, ghost, danger (soft fill), danger-solid
 * (the typed-confirm "Delete and re-index").
 * @param {{ variant?: "primary" | "secondary" | "ghost" | "danger" | "danger-solid", icon?: import("react").ReactNode } & import("react").ButtonHTMLAttributes<HTMLButtonElement>} props
 */
export default function Button({ variant = "primary", icon, children, className = "", type = "button", ...rest }) {
  return (
    <button type={type} className={`${styles.button} ${styles[variant]} ${className}`} {...rest}>
      {icon}
      {children}
    </button>
  );
}
