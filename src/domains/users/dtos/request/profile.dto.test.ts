import { describe, expect, it } from "vitest";
import { UpdateProfileSchema } from "./profile.dto";

const parse = (about: Record<string, unknown>) => UpdateProfileSchema.safeParse({ about });

describe("UpdateProfileSchema.about", () => {
  it("aceita campos opcionais, apara espaços e permite limpar com string vazia", () => {
    const result = parse({ bio: "  Professora de cálculo.  ", lattesUrl: "", websiteUrl: "https://exemplo.edu.br/ana" });
    expect(result.success && result.data.about).toEqual({
      bio: "Professora de cálculo.",
      lattesUrl: "",
      websiteUrl: "https://exemplo.edu.br/ana",
    });
  });

  it("lattes e linkedin só aceitam o domínio certo, com https", () => {
    expect(parse({ lattesUrl: "https://lattes.cnpq.br/123" }).success).toBe(true);
    expect(parse({ linkedinUrl: "https://www.linkedin.com/in/ana" }).success).toBe(true);
    expect(parse({ lattesUrl: "https://evil.com/lattes.cnpq.br" }).success).toBe(false);
    expect(parse({ linkedinUrl: "https://notlinkedin.com/in/ana" }).success).toBe(false);
    expect(parse({ lattesUrl: "http://lattes.cnpq.br/123" }).success).toBe(false);
  });

  it("bloqueia esquemas perigosos e links malformados", () => {
    expect(parse({ websiteUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(parse({ websiteUrl: "exemplo.com" }).success).toBe(false);
  });

  it("respeita os limites de tamanho", () => {
    expect(parse({ bio: "a".repeat(501) }).success).toBe(false);
    expect(parse({ institution: "a".repeat(121) }).success).toBe(false);
    expect(parse({ bio: "a".repeat(500) }).success).toBe(true);
  });
});
