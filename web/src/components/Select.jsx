import { ChevronIcon } from "./icons/index.js";
import styles from "./Select.module.css";

/**
 * A native select in the Figma shell (border, r10, chevron) with a fixed prefix such as "Run ·". Native keeps
 * keyboard and screen-reader behaviour; the prefix is part of the accessible name.
 * @param {{ label: string, prefix?: string, value: string, options: { value: string, label: string }[],
 *   onChange: (value: string) => void, disabled?: boolean }} props
 */
export default function Select({ label, prefix, value, options, onChange, disabled = false }) {
  return (
    <label className={styles.wrap} data-disabled={disabled}>
      <span className="visually-hidden">{label}</span>
      {prefix ? (
        <span className={styles.prefix} aria-hidden="true">
          {prefix}
        </span>
      ) : null}
      <select className={styles.select} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronIcon size={16} />
    </label>
  );
}
