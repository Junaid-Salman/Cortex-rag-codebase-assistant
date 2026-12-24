import Icon from "./Icon.jsx";

/** Figma icon "alert" (24 x 24 outline, stroke follows the text colour). */
export default function AlertIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M21.7 18L13.7 4C13.527 3.6874 13.2735 3.42683 12.9657 3.24539C12.658 3.06394 12.3073 2.96825 11.95 2.96825C11.5927 2.96825 11.242 3.06394 10.9342 3.24539C10.6265 3.42683 10.373 3.6874 10.2 4L2.2 18C2.02128 18.3091 1.92855 18.6603 1.93143 19.0173C1.93431 19.3743 2.0327 19.724 2.21638 20.0302C2.40006 20.3363 2.66234 20.5877 2.97598 20.7582C3.28962 20.9288 3.6432 21.0123 4 21H20C20.3483 20.9944 20.6892 20.898 20.9888 20.7202C21.2884 20.5424 21.5364 20.2894 21.7081 19.9863C21.8799 19.6832 21.9695 19.3404 21.9681 18.9921C21.9666 18.6437 21.8742 18.3017 21.7 18Z"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
      <path d="M12 9V13" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path d="M12 17H12.01" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
