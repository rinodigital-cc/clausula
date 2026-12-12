import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth/web";
import { PageHead } from "@/ui/components";

export const metadata: Metadata = { title: "Nova corretora · Plataforma" };

export default async function NewBrokeragePage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  await requirePlatformAdmin();
  const { erro } = await searchParams;
  return (
    <div className="stack-lg">
      <PageHead title="Nova corretora" lead="A corretora começa em modo teste. O responsável recebe um convite da Vera.ia, com o nome dele e a sua mensagem, para criar a senha." />
      <section className="card card-pad">
        <form action="/plataforma/nova/criar" method="post" className="stack" aria-label="Criar corretora">
          {erro ? <p className="alert alert-danger" role="alert">{erro}</p> : null}
          <div className="form-grid">
            <div className="field"><label htmlFor="nome">Nome da corretora</label><input id="nome" name="nome" required minLength={2} maxLength={160} className="input" /></div>
            <div className="field"><label htmlFor="responsavel">Nome do responsável (opcional)</label><input id="responsavel" name="responsavel" maxLength={120} autoComplete="off" className="input" aria-describedby="responsavel-ajuda" /><span className="help" id="responsavel-ajuda">O convite começa com “Olá, [primeiro nome]”.</span></div>
            <div className="field"><label htmlFor="email">E-mail do responsável</label><input id="email" name="email" type="email" required maxLength={254} className="input" /></div>
            <div className="field span-all"><label htmlFor="seguradoras">Seguradoras (opcional)</label><textarea id="seguradoras" name="seguradoras" className="textarea" rows={3} aria-describedby="seguradoras-ajuda" /><span className="help" id="seguradoras-ajuda">Uma por linha. A corretora pode completar o catálogo depois.</span></div>
            <div className="field span-all"><label htmlFor="mensagem">Mensagem pessoal no convite (opcional)</label><textarea id="mensagem" name="mensagem" className="textarea" rows={3} maxLength={600} aria-describedby="mensagem-ajuda" /><span className="help" id="mensagem-ajuda">Aparece em destaque no e-mail, assinada com o seu nome. Até 600 caracteres.</span></div>
          </div>
          <label className="check"><input type="checkbox" name="implantador" /><span>Participar como administrador para ajudar na implantação. Isso concede acesso aos dados desta corretora.</span></label>
          <div><button type="submit" className="btn btn-primary">Criar corretora</button></div>
        </form>
      </section>
    </div>
  );
}
