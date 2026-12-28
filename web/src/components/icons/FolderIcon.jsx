import Icon from "./Icon.jsx";

/** Figma icon "folder" (24 x 24 outline, stroke follows the text colour). */
export default function FolderIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M4 20H20C20.5304 20 21.0391 19.7893 21.4142 19.4142C21.7893 19.0391 22 18.5304 22 18V8C22 7.46956 21.7893 6.96086 21.4142 6.58578C21.0391 6.21071 20.5304 6 20 6H12.1C11.7638 6.00496 11.4318 5.9251 11.1347 5.76779C10.8376 5.61048 10.5849 5.38081 10.4 5.1L9.6 3.9C9.41512 3.61918 9.16244 3.38951 8.8653 3.2322C8.56817 3.0749 8.23617 2.99503 7.9 3H4C3.46957 3 2.96086 3.21071 2.58579 3.58578C2.21071 3.96086 2 4.46956 2 5V18C2 19.1 2.9 20 4 20Z"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="currentColor"
      />
    </Icon>
  );
}
