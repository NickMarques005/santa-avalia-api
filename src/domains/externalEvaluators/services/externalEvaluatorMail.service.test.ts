import { describe, expect, it } from "vitest";
import { mailTemplates } from "@resources/mail/mailTemplates/mailTemplates";
import { buildAnswerItems } from "./externalEvaluatorMail.service";

describe("e-mails do avaliador externo", () => {
    it("a cópia escapa o que o avaliador digitou (resposta, comentário, nome)", () => {
        const { html } = mailTemplates.externalEvaluationCopy({
            name: "<b>Carlos</b>",
            contextName: "Feira",
            projectName: "Projeto",
            formTitle: "Ficha",
            submittedAt: "05/11/2026",
            finalGrade: "8,5",
            items: [{ question: "Q1", answer: "<script>alert(1)</script>" }],
            generalFeedback: "<img src=x onerror=alert(1)>",
        });
        expect(html).not.toContain("<script>");
        expect(html).not.toContain("<img src=x");
        expect(html).toContain("&lt;script&gt;");
    });

    it("lista as perguntas respondidas na ordem do formulário", () => {
        const sections = [
            {
                content: [
                    { type: "question", id: "q2", question: "Segunda", questionType: "short_text" },
                    { type: "title-description" },
                    { type: "question", id: "q1", question: "Primeira", questionType: "short_text" },
                    { type: "question", id: "q3", question: "Sem resposta", questionType: "short_text" },
                ],
            },
        ];
        const answers = [
            { questionId: "q1", sectionId: "s", questionType: "short_text", answer: "um" },
            { questionId: "q2", sectionId: "s", questionType: "short_text", answer: "dois" },
        ];
        expect(buildAnswerItems(sections, answers)).toEqual([
            { question: "Segunda", answer: "dois" },
            { question: "Primeira", answer: "um" },
        ]);
    });
});
