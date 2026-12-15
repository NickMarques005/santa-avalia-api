import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findByIdLean: vi.fn(),
  updateById: vi.fn(),
  addEditors: vi.fn(),
  resolveImageField: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("../repositories/form.repository", () => ({
  FormRepository: { findByIdLean: mocks.findByIdLean, updateById: mocks.updateById, addEditors: mocks.addEditors },
}));
vi.mock("../helpers/syncSectionImages.helper", () => ({
  resolveImageField: mocks.resolveImageField,
  resolveFormSnapshotField: vi.fn(),
  syncSectionImages: vi.fn(),
  referenceSectionImages: vi.fn(),
  referenceSingleImage: vi.fn(),
  referenceHeaderImages: vi.fn(),
}));
vi.mock("./form.shared", () => ({ fmt: (doc: unknown) => doc, notifyFormChange: mocks.notify }));
vi.mock("@domains/admin/services/usageRecorder.service", () => ({ recordFormEdit: vi.fn() }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn().mockResolvedValue(null) }));
vi.mock("@domains/formAssignments/services/formAssignment.service", () => ({ FormAssignmentService: {} }));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));

import { updateFormService } from "./formCrud.service";
import { DEFAULT_FORM_SETTINGS } from "../helpers/defaultFormSettings";

const FORM_ID = "form-1";

const baseForm = () => ({
  id: FORM_ID,
  title: "Form",
  status: "draft",
  header: { title: "Cabeçalho", description: "Descrição", bannerUrl: "https://img/banner", bannerImageId: "forms/banner" },
  theme: { color: "blue" },
  scoring: { scale: { min: 0, max: 10 }, autoDistribute: true, showPointsPreview: true },
  settings: DEFAULT_FORM_SETTINGS,
});

/** `$set` e `$unset` da única escrita feita pelo PATCH. */
const lastWrite = () => {
  const [, set, unset] = mocks.updateById.mock.calls[0];
  return { set: set as Record<string, unknown>, unset: unset as string[] };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findByIdLean.mockResolvedValue(baseForm());
  mocks.updateById.mockImplementation(async () => baseForm());
  mocks.resolveImageField.mockImplementation(async (_oldUrl, _oldId, url, imageId) => ({ url, imageId: imageId ?? null }));
});

describe("updateFormService — escrita por campo (colaboradores não se sobrescrevem)", () => {
  it("header parcial grava só os campos que vieram", async () => {
    await updateFormService(FORM_ID, { header: { title: "Novo título" } });

    const { set, unset } = lastWrite();
    expect(set["header.title"]).toBe("Novo título");
    expect(Object.keys(set).filter((key) => key.startsWith("header"))).toEqual(["header.title"]);
    expect(unset).toEqual([]);
    expect(mocks.resolveImageField).not.toHaveBeenCalled();
  });

  it("tema troca só a cor, sem tocar no resto", async () => {
    await updateFormService(FORM_ID, { theme: { color: "red" } });

    const { set } = lastWrite();
    expect(set["theme.color"]).toBe("red");
    expect(set).not.toHaveProperty("theme");
    expect(set).not.toHaveProperty("header.title");
  });

  it("configurações gravam só as folhas que mudaram (grupo → campo)", async () => {
    await updateFormService(FORM_ID, { settings: { experience: { shuffleQuestions: true } } });

    const { set } = lastWrite();
    expect(Object.keys(set).filter((key) => key.startsWith("settings"))).toEqual(["settings.experience.shuffleQuestions"]);
    expect(set["settings.experience.shuffleQuestions"]).toBe(true);
  });

  it("configurações levam junto o que a normalização derivou (média acompanha a nota máxima)", async () => {
    mocks.findByIdLean.mockResolvedValue({
      ...baseForm(),
      settings: { ...DEFAULT_FORM_SETTINGS, evaluation: { ...DEFAULT_FORM_SETTINGS.evaluation, setAverageScore: true, averageScore: 6 } },
    });

    await updateFormService(FORM_ID, { settings: { evaluation: { maxScore: 100 } } });

    const { set } = lastWrite();
    expect(set["settings.evaluation.maxScore"]).toBe(100);
    expect(set["settings.evaluation.averageScore"]).toBe(60);
  });

  it("imagem do header só passa pelo storage quando veio no patch, com o par completo", async () => {
    await updateFormService(FORM_ID, { header: { bannerImageId: "temp/novo" } });

    expect(mocks.resolveImageField).toHaveBeenCalledTimes(1);
    // URL não veio: fica a atual
    expect(mocks.resolveImageField.mock.calls[0].slice(0, 4)).toEqual([
      "https://img/banner",
      "forms/banner",
      "https://img/banner",
      "temp/novo",
    ]);
    expect(lastWrite().set).toHaveProperty("header.bannerImageId", "temp/novo");
  });

  it("campo apagado (null) vira $unset", async () => {
    await updateFormService(FORM_ID, { header: { description: null } });

    const { set, unset } = lastWrite();
    expect(unset).toEqual(["header.description"]);
    expect(set).not.toHaveProperty("header.description");
  });

  it("sem objeto no documento ainda, grava o objeto inteiro", async () => {
    mocks.findByIdLean.mockResolvedValue({ ...baseForm(), theme: undefined });

    await updateFormService(FORM_ID, { theme: { color: "green" } });

    expect(lastWrite().set.theme).toEqual({ color: "green" });
  });
});
