import { describe, expect, it } from "vitest";
import { parseAskUserQuestionFromAssistantContent } from "./coach-ask-user-question-hydrate";

describe("question batch recovery", () => {
  it("retains all eight complete questions when the surrounding legacy JSON is truncated", () => {
    const questions = Array.from({ length: 8 }, (_, index) => ({
      id: `gap_${index}`,
      header: `条件 ${index + 1}`,
      question: `请选择条件 ${index + 1}`,
      options: [
        { value: "a", label: "方案一", description: "第一个选择" },
        { value: "b", label: "方案二", description: "第二个选择" },
      ],
    }));
    const truncated = '{"questions":[' + questions.map((question) => JSON.stringify(question)).join(",");
    const result = parseAskUserQuestionFromAssistantContent("```json\n" + truncated + "\n```");
    expect(result?.questions.map((question) => question.id)).toEqual(questions.map((question) => question.id));
  });
});
