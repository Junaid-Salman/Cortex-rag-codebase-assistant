import Icon from "./Icon.jsx";

/** Figma icon "check" (24 x 24 outline, stroke follows the text colour). */
export default function CheckIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 6L9 17L4 12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
