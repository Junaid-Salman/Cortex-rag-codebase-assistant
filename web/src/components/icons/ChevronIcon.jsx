import Icon from "./Icon.jsx";

/** Figma icon "chevron" (24 x 24 outline, stroke follows the text colour). */
export default function ChevronIcon(props) {
  return (
    <Icon {...props}>
      <path d="M6 9L12 15L18 9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
