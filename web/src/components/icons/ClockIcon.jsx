import Icon from "./Icon.jsx";

/** Figma icon "clock" (24 x 24 outline, stroke follows the text colour). */
export default function ClockIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12Z"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
      <path d="M12 6V12L16 14" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
