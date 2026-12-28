import styles from "./Segmented.module.css";

/**
 * Segmented control (radio group): track `surface-2`, selected option on `surface`.
 * @param {{ label: string, value: string, options: { value: string, label: string }[], onChange: (value: string) => void }} props
 */
export default function Segmented({ label, value, options, onChange }) {
  return (
    <div className={styles.group} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={styles.option}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
