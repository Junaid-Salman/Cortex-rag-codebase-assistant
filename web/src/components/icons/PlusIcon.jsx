import Icon from "./Icon.jsx";

/** Figma icon "plus" (24 x 24 outline, stroke follows the text colour). */
export default function PlusIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 12H19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path d="M12 5V19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
