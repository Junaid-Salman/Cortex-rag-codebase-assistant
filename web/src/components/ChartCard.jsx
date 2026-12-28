import { useId } from "react";
import Card from "./Card.jsx";
import Segmented from "./Segmented.jsx";
import styles from "./ChartCard.module.css";

/**
 * The frame both Lab charts share: title, optional legend, and the Chart / Table switch (Q39). The caller renders
 * the chart or the table for the current `view`.
 * @param {{ title: string, legend?: import("react").ReactNode, view: "chart" | "table", onView: (v: "chart" | "table") => void,
 *   className?: string, children: import("react").ReactNode }} props
 */
export default function ChartCard({ title, legend, view, onView, className = "", children }) {
  const id = useId();
  return (
    <Card className={`${styles.card} ${className}`} aria-labelledby={id}>
      <div className={styles.header}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {legend}
        <div className={styles.toggle}>
          <Segmented
            label={`${title}: view`}
            value={view}
            options={[
              { value: "chart", label: "Chart" },
              { value: "table", label: "Table" },
            ]}
            onChange={onView}
          />
        </div>
      </div>
      {children}
    </Card>
  );
}
