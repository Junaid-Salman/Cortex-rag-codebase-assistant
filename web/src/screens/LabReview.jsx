import { getEvalReview } from "../api/endpoints.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import CopyText from "../components/CopyText.jsx";
import ErrorCard from "../components/ErrorCard.jsx";
import ReviewText from "../components/ReviewText.jsx";
import StateCard from "../components/StateCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import { getCopy } from "../lib/errorCopy.js";
import { useEvalResource } from "../state/useEvalResource.js";
import styles from "./LabReview.module.css";

/**
 * The Review notes view: the whole `review.md` exactly as written (caveats included), under a note that it is the
 * manual review. A missing file is "No review notes yet"; any other failure is an error card with Try again.
 */
export default function LabReview() {
  const review = useEvalResource("review", getEvalReview);
  if (review.status === "loading" || review.status === "idle") {
    return <div className={styles.skeleton} aria-busy="true" aria-label="Loading the review" />;
  }
  if (review.status === "error") {
    if (review.error?.code === "NOT_FOUND") {
      const copy = getCopy("NOT_FOUND", "review", review.error);
      return (
        <StateCard title={copy.title}>
          <CopyText text={copy.body} />
        </StateCard>
      );
    }
    return (
      <ErrorCard error={review.error} context="review">
        <Button variant="secondary" onClick={review.retry}>
          Try again
        </Button>
      </ErrorCard>
    );
  }
  return (
    <>
      <StatusBanner
        tone="neutral"
        icon="check"
        title="Manual review, written by hand and shown exactly as written, caveats included."
      />
      <Card className={styles.card} as="article" aria-label="Review notes">
        <ReviewText text={review.data?.text ?? ""} />
      </Card>
    </>
  );
}
