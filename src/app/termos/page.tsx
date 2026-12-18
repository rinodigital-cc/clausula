import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/ui/brand";
import { SiteFooter, SiteHeader } from "@/ui/site";
import { Alert } from "@/ui/components";

export const metadata: Metadata = { title: "Termos de uso" };

const TERMS_UPDATED_AT = "18 de dezembro de 2026";

export default function TermosPage() {
  return (
    <>
      <SiteHeader />
      <main id="conteudo" className="section">
        <article className="container legal stack" style={{ maxWidth: 820 }}>
          <h1>Termos de uso</h1>
          <Alert tone="info" title={`Versão do piloto, atualizada em ${TERMS_UPDATED_AT}.`}>
            Valem para o período de testes com corretoras convidadas. Antes do lançamento comercial, os termos passam por
            revisão jurídica; se algo mudar, avisamos quem usa a plataforma.
          </Alert>

          <h2>O que é a {BRAND.name}</h2>
          <p>
            Uma ferramenta de apoio à consulta para corretores de seguros, oferecida pela ApoIA Seguro. Ela responde perguntas
            com base nos documentos que a própria corretora envia e mostra de onde tirou cada informação.
          </p>

          <h2>Piloto gratuito</h2>
          <p>
            Durante o piloto, o acesso é gratuito e só por convite. A plataforma está em evolução: funções podem mudar, ficar
            fora do ar por alguns momentos ou ter limites de uso diário. Podemos encerrar o piloto avisando com antecedência
            razoável. Seu retorno sobre o que funciona e o que falta é a parte mais valiosa deste período.
          </p>

          <h2>As respostas são apoio, não garantia</h2>
          <p>
            A {BRAND.name} não é seguradora nem corretora, não presta aconselhamento jurídico e não garante cobertura. A
            inteligência artificial pode errar ou deixar de encontrar uma informação. Antes de orientar um cliente, confira a fonte
            citada, a apólice e as condições da seguradora. A decisão e a orientação ao cliente são sempre do corretor.
          </p>

          <h2>Conta e acesso</h2>
          <p>
            Cada pessoa usa a própria conta, criada a partir de um convite. Não compartilhe sua senha. O administrador da
            corretora decide quem entra, pode remover acessos e responde pelo uso da equipe.
          </p>

          <h2>Documentos que a corretora envia</h2>
          <p>
            Os documentos continuam sendo da corretora. Ao enviar, você confirma que a corretora tem direito de usá-los para esta
            finalidade. Não envie dados pessoais de clientes (apólices individuais, propostas preenchidas, documentos de
            sinistro): o piloto foi pensado para condições gerais, manuais e materiais da própria corretora.
          </p>

          <h2>Uso adequado</h2>
          <p>
            Não é permitido tentar acessar dados de outra corretora, contornar limites de uso, automatizar consultas em massa ou
            usar a plataforma para fins ilegais. Podemos suspender o acesso em caso de abuso.
          </p>

          <h2>Privacidade</h2>
          <p>
            Como tratamos os dados está na <Link href="/privacidade">política de privacidade</Link>.
          </p>

          <h2>Contato</h2>
          <p>
            Dúvidas, sugestões ou problemas: use o <Link href="/contato">formulário de contato</Link> ou fale com quem convidou
            sua corretora para o piloto.
          </p>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
