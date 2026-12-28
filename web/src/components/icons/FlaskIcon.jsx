import Icon from "./Icon.jsx";

/** Figma icon "flask" (24 x 24 outline, stroke follows the text colour). */
export default function FlaskIcon(props) {
  return (
    <Icon {...props}>
      <path d="M10 2V9.3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path d="M14 9.3V2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path d="M8.5 2H15.5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
      <path
        d="M14 9.3C15.4733 9.77645 16.7282 10.7632 17.5386 12.0826C18.3491 13.4021 18.6618 14.9675 18.4207 16.497C18.1795 18.0266 17.4002 19.4198 16.2231 20.4258C15.046 21.4319 13.5484 21.9847 12 21.9847C10.4516 21.9847 8.95397 21.4319 7.77687 20.4258C6.59977 19.4198 5.82048 18.0266 5.57932 16.497C5.33815 14.9675 5.65095 13.4021 6.46139 12.0826C7.27183 10.7632 8.52667 9.77645 10 9.3"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
      <path d="M5.5 16H18.5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </Icon>
  );
}
