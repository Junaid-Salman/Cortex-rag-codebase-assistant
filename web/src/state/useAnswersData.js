import { getAnswerSet, getEvalDataset, listAnswerSets } from "../api/endpoints.js";
import { answeredQuestions } from "../lib/labData.js";
import { useEvalResource } from "./useEvalResource.js";
import { useEvalResources } from "./useEvalResources.js";

/**
 * Everything the Answers view needs: the answer-set list, each set (one cached request per set) and the dataset.
 * Nothing is fetched while `enabled` is false (the Lab's other views). A set that fails keeps its own error and retry
 * while the others stay usable; `answered` lists the ids answered by the sets that did load, in dataset order.
 * @param {boolean} enabled
 */
export function useAnswersData(enabled) {
  const list = useEvalResource(enabled ? "answer-sets" : null, listAnswerSets);
  const dataset = useEvalResource(enabled ? "dataset" : null, getEvalDataset);
  const ids = (list.data?.answerSets ?? []).map((s) => s.id);
  const sets = useEvalResources(
    enabled && list.status === "ready"
      ? ids.map((id) => ({ key: `answers:${id}`, load: () => getAnswerSet(id) }))
      : null,
  ).map((resource, i) => ({ ...resource, id: ids[i], summary: list.data.answerSets[i] }));
  const loaded = sets.filter((s) => s.status === "ready").map((s) => s.data);
  return { list, dataset, sets, answered: answeredQuestions(dataset.data, loaded) };
}
