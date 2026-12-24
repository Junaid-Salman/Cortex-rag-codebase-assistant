import Icon from "./Icon.jsx";

/** Figma icon "stop" (24 x 24 outline, stroke follows the text colour). */
export default function StopIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M8 6H16C17.1046 6 18 6.89543 18 8V16C18 17.1046 17.1046 18 16 18H8C6.89543 18 6 17.1046 6 16V8C6 6.89543 6.89543 6 8 6Z"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
    </Icon>
  );
}
