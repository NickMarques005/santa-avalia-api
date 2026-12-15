import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ACCESS_POLICY,
  canAccess,
  isInstitutional,
  normalizePolicy,
  resolveInitialStatus,
} from "./accessPolicy.rules";

const policy = (over: Partial<typeof DEFAULT_ACCESS_POLICY> = {}) =>
  normalizePolicy({ ...DEFAULT_ACCESS_POLICY, ...over });

afterEach(() => {
  delete process.env.DEFAULT_INSTITUTIONAL_DOMAIN;
});

describe("normalizePolicy", () => {
  it("mantém a aprovação de administrador mesmo se removida", () => {
    expect(policy({ approvalRequired: [] }).approvalRequired).toEqual(["administrador"]);
  });

  it("exigir no login implica exigir na criação de conta", () => {
    expect(policy({ signInRequired: ["gerente"] }).signUpRequired).toEqual(["gerente"]);
  });

  it("limpa, deduplica e tira o domínio padrão dos extras", () => {
    expect(policy({ extraDomains: ["@Exemplo.edu.br", "exemplo.edu.br", "unisanta.br"] }).extraDomains)
      .toEqual(["exemplo.edu.br"]);
  });
});

describe("isInstitutional", () => {
  it("usa o domínio padrão do env e compara exato", () => {
    expect(isInstitutional("ana@UNISANTA.BR", policy())).toBe(true);
    expect(isInstitutional("ana@aluno.unisanta.br", policy())).toBe(false);
    expect(isInstitutional("ana@gmail.com", policy())).toBe(false);
  });

  it("aceita domínios extras e respeita o env", () => {
    process.env.DEFAULT_INSTITUTIONAL_DOMAIN = "outra.edu";
    expect(isInstitutional("ana@exemplo.edu.br", policy({ extraDomains: ["exemplo.edu.br"] }))).toBe(true);
    expect(isInstitutional("ana@outra.edu", policy())).toBe(true);
    expect(isInstitutional("ana@unisanta.br", policy())).toBe(false);
  });
});

describe("canAccess", () => {
  it("padrão liberado para todos", () => {
    expect(canAccess("signUp", "ana@gmail.com", "administrador", policy())).toBe(true);
    expect(canAccess("signIn", "ana@gmail.com", "gerente", policy())).toBe(true);
  });

  it("exigir só na criação não barra o login de quem já tem conta", () => {
    const p = policy({ signUpRequired: ["avaliador"] });
    expect(canAccess("signUp", "ana@gmail.com", "avaliador", p)).toBe(false);
    expect(canAccess("signIn", "ana@gmail.com", "avaliador", p)).toBe(true);
    expect(canAccess("signUp", "ana@unisanta.br", "avaliador", p)).toBe(true);
  });
});

describe("resolveInitialStatus", () => {
  it("externo aguarda aprovação só nos cargos marcados", () => {
    expect(resolveInitialStatus("ana@gmail.com", "administrador", policy())).toBe("awaiting_approval");
    expect(resolveInitialStatus("ana@gmail.com", "gerente", policy())).toBe("active");
    expect(resolveInitialStatus("ana@unisanta.br", "administrador", policy())).toBe("active");
  });
});
