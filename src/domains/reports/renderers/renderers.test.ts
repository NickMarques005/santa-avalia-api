import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { ReportContent } from "../documents/reportDocument.types";
import { csvCell, renderCsv } from "./csv.renderer";
import { renderDocx } from "./docx.renderer";
import { renderPdf } from "./pdf.renderer";
import { renderXlsx } from "./xlsx.renderer";
import { getDefaultReportLogo } from "../services/reportLogo.service";

/** Cobre TODOS os tipos de parte. Com `REPORT_SAMPLE_DIR` definido, os arquivos gerados são gravados lá para conferência visual. */
const manyRows = Array.from({ length: 60 }, (_, index) => ({
    rank: index + 1,
    project: `Projeto número ${index + 1} com um nome razoavelmente comprido para quebrar linha`,
    score: 10 - index / 8,
    percent: 100 - index * 1.3,
    evaluations: 3 + (index % 4),
    note: index % 7 === 0 ? "Nota revisada após o encerramento" : null,
}));

const content: ReportContent = {
    title: "Relatório do evento — Feira de Ciências 2026",
    subtitle: "Feira de Ciências 2026 · Relatório do evento",
    generatedAt: "2026-10-03T15:30:00.000Z",
    sections: [
        {
            id: "summary",
            title: "Resumo executivo",
            parts: [
                {
                    type: "keyValue",
                    entries: [
                        { label: "Evento", value: "Feira de Ciências 2026" },
                        { label: "Projetos", value: 60, kind: "integer" },
                        { label: "Nota média dos projetos", value: 71.456, kind: "percent" },
                        { label: "Integrantes", value: "Ana, Bia, Carla, Davi, Eva, Fábio, Gabi, Hugo, Iara, João, Kátia, Léo, Maria, Nuno, Olga" },
                        { label: "Resultado congelado em", value: "2026-10-03T15:30:00.000Z", kind: "date" },
                    ],
                },
            ],
        },
        {
            id: "project_ranking",
            title: "Ranking de projetos",
            parts: [
                { type: "heading", text: "Biologia" },
                {
                    type: "table",
                    columns: [
                        { key: "rank", label: "Posição", kind: "integer", align: "center", weight: 0.7 },
                        { key: "project", label: "Projeto", weight: 3 },
                        { key: "score", label: "Nota", kind: "score", align: "right", weight: 0.8 },
                        { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 0.9 },
                        { key: "evaluations", label: "Avaliações", kind: "integer", align: "right", weight: 0.9 },
                        { key: "note", label: "Observação", weight: 2 },
                    ],
                    rows: manyRows,
                    highlightRows: [0, 1, 2],
                },
                { type: "note", tone: "info", text: "Empates dividem a posição (1, 1, 3). Projetos sem nota ficam no fim." },
            ],
        },
        {
            id: "score_distribution_chart",
            title: "Distribuição de notas",
            parts: [
                {
                    type: "columnChart",
                    title: "Projetos por faixa de nota (escala normalizada de 0 a 10)",
                    bins: Array.from({ length: 10 }, (_, index) => ({ label: `${index}–${index + 1}`, value: [0, 0, 1, 2, 4, 9, 14, 17, 9, 4][index] })),
                    xLabel: "Faixa de nota",
                    yLabel: "Projetos",
                },
            ],
        },
        {
            id: "score_chart",
            title: "Gráfico de notas",
            parts: [
                {
                    type: "barChart",
                    title: "Aproveitamento por critério",
                    valueKind: "percent",
                    items: [
                        { label: "Método científico e rigor da pesquisa", value: 82.5, max: 100 },
                        { label: "Apresentação", value: 64, max: 100 },
                        { label: "Inovação", value: 91.2, max: 100 },
                    ],
                },
                {
                    type: "scatterChart",
                    title: "Nota × número de avaliações",
                    xLabel: "Avaliações",
                    yLabel: "Nota (%)",
                    yMax: 100,
                    points: manyRows.map((row) => ({ label: row.project, x: row.evaluations, y: row.percent })),
                },
            ],
        },
        {
            id: "evaluator_feedback",
            title: "Feedbacks",
            parts: [
                { type: "paragraphs", items: ["Avaliador 1: Excelente trabalho 😀 — nota ≥ 9 → parabéns", "=HYPERLINK(\"http://evil\",\"clique\")", "Avaliador 3: ".padEnd(3000, "texto longo ")] },
                { type: "note", tone: "muted", text: "Sem dados: nenhum avaliador deixou comentário." },
            ],
        },
    ],
};

const SAMPLE_DIR = process.env.REPORT_SAMPLE_DIR;
const save = (name: string, buffer: Buffer) => {
    if (SAMPLE_DIR) fs.writeFileSync(path.join(SAMPLE_DIR, name), buffer);
};

describe("renderCsv", () => {
    it("UTF-8 com BOM, separador ';', vírgula decimal, rótulos legíveis e sem gráficos", () => {
        const buffer = renderCsv(content);
        save("amostra.csv", buffer);
        const text = buffer.toString("utf-8");
        expect(text.charCodeAt(0)).toBe(0xfeff);
        expect(text).toContain("RANKING DE PROJETOS");
        expect(text).toContain("Posição;Projeto;Nota;Percentual;Avaliações;Observação");
        expect(text).toContain("Projetos;60");
        // vírgula decimal (Excel pt-BR) e data legível, nunca ISO
        expect(text).toContain("Nota média dos projetos;71,456");
        expect(text).toContain("Resultado congelado em;03/10/2026 12:30");
        expect(text).not.toContain("T15:30:00");
        // gráficos omitidos: nenhum rótulo de faixa nem título do gráfico
        expect(text).not.toContain("Faixa de nota");
        expect(text).not.toContain("DISTRIBUIÇÃO DE NOTAS");
        // sem JSON.stringify de objeto
        expect(text).not.toMatch(/\{"/);
    });

    it("neutraliza injeção de fórmula, preserva números negativos e escapa vírgula/aspas/quebra", () => {
        expect(csvCell("=1+1")).toBe("'=1+1");
        expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
        expect(csvCell("-cmd")).toBe("'-cmd");
        expect(csvCell(-3.5)).toBe("-3,5");
        expect(csvCell(5.6000000001)).toBe("5,6");
        expect(csvCell("a;b")).toBe('"a;b"');
        expect(csvCell('diz "oi", amigo')).toBe('"diz ""oi"", amigo"');
        expect(csvCell("a\nb")).toBe('"a\nb"');
        expect(csvCell(null)).toBe("");
        expect(csvCell(Number.NaN)).toBe("");
        expect(csvCell(true)).toBe("sim");
    });
});

describe("renderPdf", () => {
    it("gera um PDF válido, multipágina, com rodapé numerado", async () => {
        const buffer = await renderPdf(content, "#1f3a5f");
        save("amostra.pdf", buffer);
        expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
        expect(buffer.subarray(-6).toString()).toContain("%%EOF");
        const pages = (buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
        expect(pages).toBeGreaterThan(2);
    });

    it("cor inválida cai no padrão em vez de derrubar a geração", async () => {
        await expect(renderPdf(content, "vermelho-escuro")).resolves.toBeInstanceOf(Buffer);
        await expect(renderPdf(content, "javascript:alert(1)")).resolves.toBeInstanceOf(Buffer);
    });

    it("relatório mínimo (só resumo) também renderiza", async () => {
        const buffer = await renderPdf({ title: "T", subtitle: null, generatedAt: content.generatedAt, sections: [content.sections[0]] });
        expect(buffer.length).toBeGreaterThan(500);
    });
});

describe("logo no cabeçalho (PDF e Word)", () => {
    const logo = getDefaultReportLogo();
    const extent = async (buffer: Buffer) => {
        const zip = await JSZip.loadAsync(buffer);
        const xml = await zip.file("word/document.xml")!.async("string");
        const [, cx, cy] = xml.match(/<wp:extent cx="(\d+)" cy="(\d+)"/) ?? [];
        return { zip, ratio: Number(cx) / Number(cy) };
    };

    it("PDF com logo embute a imagem; sem logo não", async () => {
        const withLogo = await renderPdf(content, "#1f3a5f", logo);
        save("amostra-logo.pdf", withLogo);
        expect(withLogo.toString("latin1")).toContain("/Subtype /Image");
        expect((await renderPdf(content, "#1f3a5f")).toString("latin1")).not.toContain("/Subtype /Image");
    });

    it("Word com logo leva a imagem em word/media, proporcional; sem logo não", async () => {
        const withLogo = await renderDocx(content, "#1f3a5f", logo);
        save("amostra-logo.docx", withLogo);
        const { zip, ratio } = await extent(withLogo);
        expect(zip.file(/^word\/media\//).length).toBe(1);
        expect(ratio).toBeCloseTo(logo.width / logo.height, 1);

        const without = await JSZip.loadAsync(await renderDocx(content, "#1f3a5f"));
        expect(without.file(/^word\/media\//).length).toBe(0);
    });

    it("logo larga e baixa também cabe (PDF e Word) sem distorcer", async () => {
        const wideLogo = { ...logo, width: 600, height: 60 };
        await expect(renderPdf(content, "#1f3a5f", wideLogo)).resolves.toBeInstanceOf(Buffer);
        const { ratio } = await extent(await renderDocx(content, "#1f3a5f", wideLogo));
        expect(ratio).toBeCloseTo(10, 0);
    });
});

describe("renderXlsx", () => {
    it("uma aba por seção, números como número, gráficos viram tabela + barra", async () => {
        const buffer = await renderXlsx(content, "#ff8800");
        save("amostra.xlsx", buffer);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);

        expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Resumo executivo", "Ranking de projetos", "Distribuição de notas", "Gráfico de notas", "Feedbacks"]);

        const ranking = workbook.getWorksheet("Ranking de projetos")!;
        let headerRow = 0;
        ranking.eachRow((row, number) => {
            if (row.getCell(1).value === "Posição") headerRow = number;
        });
        expect(headerRow).toBeGreaterThan(0);
        const first = ranking.getRow(headerRow + 1);
        expect(typeof first.getCell(1).value).toBe("number");
        expect(typeof first.getCell(4).value).toBe("number");
        expect(first.getCell(3).numFmt).toBe("0.00");
        expect(first.getCell(4).numFmt).toBe('0.0"%"');

        const histogram = workbook.getWorksheet("Distribuição de notas")!;
        const values: unknown[] = [];
        histogram.eachRow((row) => values.push(row.getCell(1).value));
        expect(values).toContain("Faixa de nota");

        // texto do usuário que parece fórmula fica como TEXTO (nunca vira fórmula)
        const feedback = workbook.getWorksheet("Feedbacks")!;
        const cells: unknown[] = [];
        feedback.eachRow((row) => cells.push(row.getCell(1).value));
        expect(cells.some((value) => typeof value === "string" && value.startsWith("=HYPERLINK"))).toBe(true);
        expect(cells.some((value) => typeof value === "object" && value !== null && "formula" in (value as object))).toBe(false);
    });

    it("tema de tabela pinta cabeçalho, linhas alternadas e borda com a paleta da exportação de listas", async () => {
        const buffer = await renderXlsx(content, "#ff8800", "blue");
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
        const ranking = workbook.getWorksheet("Ranking de projetos")!;
        let headerRow = 0;
        ranking.eachRow((row, number) => {
            if (row.getCell(1).value === "Posição") headerRow = number;
        });
        const header = ranking.getRow(headerRow).getCell(1);
        expect((header.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FF3B82F6");
        expect(header.border?.top?.color?.argb).toBe("FFBFDBFE");
        // 6ª linha de dados (índice ímpar, fora dos 3 destaques) usa o rowAltBg do tema; os 3 primeiros são destaque
        const zebra = ranking.getRow(headerRow + 6).getCell(1);
        expect((zebra.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFEFF6FF");
    });

    it("nomes de aba duplicados/ruins não derrubam o arquivo", async () => {
        const dup = { ...content, sections: [content.sections[0], { ...content.sections[0] }, { ...content.sections[0], title: "Aba: com/caracteres?[inválidos]" }] };
        const buffer = await renderXlsx(dup, null);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
        expect(new Set(workbook.worksheets.map((sheet) => sheet.name)).size).toBe(3);
    });
});

describe("renderDocx", () => {
    it("gera um .docx válido (zip) com o conteúdo, sem caracteres inválidos em XML", async () => {
        const dirty: ReportContent = {
            ...content,
            sections: [
                ...content.sections,
                { id: "x", title: "Controle", parts: [{ type: "paragraphs", items: ["com controle\u0000 e \u0007 sino"] }] },
            ],
        };
        const buffer = await renderDocx(dirty, "#1f3a5f");
        save("amostra.docx", buffer);

        expect(buffer.subarray(0, 2).toString()).toBe("PK");
        const zip = await JSZip.loadAsync(buffer);
        const xml = await zip.file("word/document.xml")!.async("string");
        expect(xml).toContain("Ranking de projetos");
        expect(xml).toContain("Faixa de nota"); // gráfico vira tabela com barra
        expect(xml).toContain("█");
        // eslint-disable-next-line no-control-regex -- o teste procura justamente caracteres de controle inválidos no XML
        expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
        expect(xml).toContain("com controle e  sino");
        // tabelas do ranking com cabeçalho repetido entre páginas
        expect(xml).toContain("w:tblHeader");
    });

    it("cor inválida cai no padrão", async () => {
        await expect(renderDocx(content, "nada")).resolves.toBeInstanceOf(Buffer);
    });

    const wide: ReportContent = {
        ...content,
        sections: [
            {
                id: "wide",
                title: "Ranking largo",
                parts: [
                    {
                        type: "table",
                        columns: Array.from({ length: 10 }, (_, index) => ({ key: `c${index}`, label: `Nota · Avaliação de Banca — Experiência do Usuário ${index}` })),
                        rows: [Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`c${index}`, index]))],
                    },
                ],
            },
        ],
    };

    it("tabela com muitas colunas vira página paisagem; cabeçalho com texto branco sobre cor escura", async () => {
        const zip = await JSZip.loadAsync(await renderDocx(wide, "#22e22a"));
        const xml = await zip.file("word/document.xml")!.async("string");
        expect(xml).toMatch(/w:orient="landscape"/);
        expect(xml).toContain('w:color w:val="FFFFFF"');
        expect(xml).not.toContain('w:fill="22E22A"'); // o verde-limão puro não é mais o fundo do cabeçalho
    });

    it("tabela de 10 colunas sai em 2 blocos (colunas de identificação repetidas), sem perder coluna", async () => {
        const zip = await JSZip.loadAsync(await renderDocx(wide, "#1f3a5f"));
        const xml = await zip.file("word/document.xml")!.async("string");
        expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
        // as 10 colunas aparecem (c0 e c1 repetem nos dois blocos: 10 + 2 cabeçalhos)
        expect(xml.match(/Experiência do Usuário/g)).toHaveLength(12);
    });

    it("relatório estreito continua em retrato", async () => {
        const zip = await JSZip.loadAsync(await renderDocx(content, "#1f3a5f"));
        const xml = await zip.file("word/document.xml")!.async("string");
        expect(xml).not.toMatch(/w:orient="landscape"/);
    });

    it("PDF com tabela larga usa página paisagem (A4 842 x 595)", async () => {
        const buffer = await renderPdf(wide, "#22e22a");
        expect(buffer.toString("latin1")).toMatch(/\/MediaBox \[0 0 841\.89 595\.28\]/);
    });
});

describe("renderXlsx — layout no padrão da exportação de listas", () => {
    const layoutContent: ReportContent = {
        title: "Relatório",
        subtitle: "Evento",
        generatedAt: "2026-10-01T15:00:00.000Z",
        sections: [
            {
                id: "summary",
                title: "Informações gerais",
                parts: [{ type: "keyValue", entries: [{ label: "Projeto", value: "FinData — Dashboard de Análise Financeira Preditiva" }, { label: "Nota", value: 8.5, kind: "score" }] }],
            },
            {
                id: "detail",
                title: "Avaliação 1 — Rafael Costa Duarte",
                sheetName: "Aval. 1 - Rafael",
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "section", label: "Seção" },
                            { key: "question", label: "Questão" },
                            { key: "points", label: "Nota", kind: "score", align: "right" },
                        ],
                        rows: [
                            { section: "Metodologia", question: "Quais etapas foram demonstradas?", points: 5 },
                            { section: "Metodologia", question: "Subtotal da seção", points: 5 },
                            { section: null, question: "Nota final da avaliação", points: 8.5 },
                        ],
                        highlightRows: [1],
                        totalRows: [2],
                    },
                ],
            },
            { id: "feedback", title: "Feedback", parts: [{ type: "paragraphs", items: ["Comentário longo do avaliador sobre o trabalho apresentado."] }] },
        ],
    };

    const load = async () => {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load((await renderXlsx(layoutContent, "#1f3a5f")) as unknown as ExcelJS.Buffer);
        return workbook;
    };

    it("usa o sheetName da seção e a linha de metadados em toda aba", async () => {
        const workbook = await load();
        expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Informações gerais", "Aval. 1 - Rafael", "Feedback"]);
        expect(workbook.getWorksheet("Aval. 1 - Rafael")!.getCell(1, 1).value).toBe("Avaliação 1 — Rafael Costa Duarte");
        expect(String(workbook.getWorksheet("Feedback")!.getCell(2, 1).value)).toContain("Relatório — Evento — Gerado em");
    });

    it("keyValue vira tabela Informação/Valor com a coluna de valor larga (sem quebrar em 3 linhas)", async () => {
        const sheet = (await load()).getWorksheet("Informações gerais")!;
        expect(sheet.getCell(4, 1).value).toBe("Informação");
        expect(sheet.getCell(4, 2).value).toBe("Valor");
        expect(sheet.getColumn(2).width).toBeGreaterThanOrEqual(50);
    });

    it("largura acompanha o conteúdo; cabeçalho congelado e filtro na tabela única; total e subtotal estilizados", async () => {
        const sheet = (await load()).getWorksheet("Aval. 1 - Rafael")!;
        expect(sheet.getColumn(2).width).toBeGreaterThan(sheet.getColumn(3).width ?? 0);
        expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 4 });
        expect(sheet.autoFilter).toBeTruthy();
        // linhas: 4 = cabeçalho, 5 = questão, 6 = subtotal (destaque), 7 = total (cor principal)
        expect((sheet.getCell(6, 2).fill as ExcelJS.FillPattern).fgColor?.argb).not.toBe((sheet.getCell(5, 2).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb);
        expect((sheet.getCell(7, 2).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FF1F3A5F");
        expect(sheet.getCell(7, 3).value).toBe(8.5);
        expect(sheet.getCell(7, 3).numFmt).toBe("0.00");
    });

    it("aba só com texto ganha largura para o parágrafo não ficar espremido na coluna A", async () => {
        const sheet = (await load()).getWorksheet("Feedback")!;
        expect(sheet.getColumn(1).width).toBeGreaterThanOrEqual(10);
        expect(sheet.getColumn(5).width).toBeGreaterThanOrEqual(10);
    });
});
