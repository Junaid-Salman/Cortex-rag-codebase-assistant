import Icon from "./Icon.jsx";

/** Figma icon "search" (24 x 24 outline, stroke follows the text colour). */
export default function SearchIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M19 11C19 15.4183 15.4183 19 11 19C6.58172 19 3 15.4183 3 11C3 6.58172 6.58172 3 11 3C15.4183 3 19 6.58172 19 11Z"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
      <path d="M21 21L16.7 16.7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
