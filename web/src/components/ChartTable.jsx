import styles from "./ChartTable.module.css";

/**
 * The table alternative to a chart (Q39): the same numbers, formatted the same way, as a real table so keyboard and
 * screen-reader users (and anyone who wants to copy a number) are not left with an image.
 * @param {{ caption: string, rowHeader: string, columns: string[], rows: { key: string, label: string, cells: string[] }[] }} props
 */
export default function ChartTable({ caption, rowHeader, columns, rows }) {
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{rowHeader}</th>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {row.cells.map((cell, i) => (
                <td key={columns[i]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
