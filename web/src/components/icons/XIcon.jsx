import Icon from "./Icon.jsx";

/** Figma icon "x" (24 x 24 outline, stroke follows the text colour). */
export default function XIcon(props) {
  return (
    <Icon {...props}>
      <path d="M18 6L6 18" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path d="M6 6L18 18" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
