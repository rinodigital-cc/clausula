import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/ui/brand";
import { SiteFooter, SiteHeader } from "@/ui/site";
import { Alert } from "@/ui/components";

export const metadata: Metadata = { title: "Privacidade" };

const PRIVACY_UPDATED_AT = "18 de dezembro de 2026";

export default function PrivacidadePage() {
  return (
    <>
      <SiteHeader />
      <main id="conteudo" className="section">
        <article className="container legal stack" style={{ maxWidth: 820 }}>
          <h1>Privacidade</h1>
          <Alert tone="info" title={`Versão do piloto, atualizada em ${PRIVACY_UPDATED_AT}.`}>
            Vale para o período de testes com corretoras convidadas. Antes do lançamento comercial, o texto passa por revisão
            jurídica; se algo mudar, avisamos quem usa a plataforma.
          </Alert>

          <h2>Quem cuida dos seus dados</h2>
          <p>
            A {BRAND.name} é um produto da ApoIA Seguro. A ApoIA Seguro decide como tratar os dados de cadastro e de uso da
            plataforma. Os documentos que uma corretora envia continuam sendo da corretora: nós só os tratamos para prestar o
            serviço a ela, seguindo as instruções dela.
          </p>

          <h2>Quais dados tratamos</h2>
          <ul>
            <li>
              <strong>Formulário de contato:</strong> nome, e-mail e, se você informar, corretora, telefone, tamanho da equipe e
              mensagem.
            </li>
            <li>
              <strong>Quem usa a plataforma:</strong> nome, e-mail, papel na corretora, perguntas feitas, respostas, avaliações e
              observações escritas pela equipe.
            </li>
            <li>
              <strong>Documentos:</strong> os PDFs enviados pela corretora (condições gerais, manuais e similares) e o texto
              extraído deles.
            </li>
            <li>
              <strong>Registros de segurança:</strong> data e hora de acesso e ações administrativas. O endereço de rede é
              guardado só como resumo criptográfico irreversível, para limitar abusos.
            </li>
          </ul>

          <h2>Para que usamos</h2>
          <p>
            Para dar acesso à plataforma, responder às consultas com base nos documentos da própria corretora, enviar e-mails de
            acesso (convite, criação e troca de senha), manter a segurança, medir o uso durante o piloto e responder a quem nos
            procura. Não vendemos dados e não os usamos para publicidade.
          </p>

          <h2>Inteligência artificial</h2>
          <p>
            Para escrever a resposta, a pergunta e os trechos dos documentos da corretora que se relacionam com ela são enviados ao
            Google Cloud (serviço Vertex AI). Pelas condições do Google Cloud, esse conteúdo não é usado para treinar os modelos
            do Google. A resposta sempre mostra a fonte para que o corretor confira; a {BRAND.name} não garante cobertura nem
            substitui a análise da apólice e da seguradora.
          </p>

          <h2>Com quem compartilhamos</h2>
          <p>Só com os fornecedores necessários para a plataforma funcionar, cada um com o mínimo de dados para a sua tarefa:</p>
          <ul>
            <li><strong>Supabase:</strong> banco de dados e armazenamento dos PDFs, em servidores no Brasil (São Paulo).</li>
            <li><strong>Vercel:</strong> hospedagem do site e da plataforma.</li>
            <li><strong>Google Cloud (Vertex AI):</strong> geração das respostas, como descrito acima.</li>
            <li><strong>Resend:</strong> envio dos e-mails de acesso (recebe nome e e-mail do destinatário).</li>
            <li><strong>GitHub:</strong> guarda as cópias de segurança, sempre cifradas.</li>
          </ul>
          <p>
            Alguns desses fornecedores podem processar dados fora do Brasil. Nesses casos, a transferência segue as garantias
            previstas na LGPD e nos contratos desses serviços. Fora isso, só compartilhamos dados se a lei ou uma autoridade
            exigir.
          </p>

          <h2>Ditado por voz</h2>
          <p>
            O uso do microfone é opcional e depende da sua autorização. O reconhecimento de voz utiliza o serviço do navegador;
            no Chrome, o áudio pode ser enviado aos servidores do Google para transcrição. O tratamento pelo fornecedor segue
            suas próprias políticas de privacidade. A {BRAND.name} recebe o texto transcrito, que você pode revisar antes de
            enviar a consulta. Não enviamos nem armazenamos a gravação de áudio em nossos servidores por meio deste recurso.
            Você pode optar por digitar a pergunta e revogar a permissão do microfone nas configurações do navegador.
          </p>

          <h2>Documentos enviados</h2>
          <p>
            Cada corretora vê apenas os próprios documentos, perguntas e respostas: o isolamento é aplicado no banco de dados e
            testado a cada mudança. Os documentos não são compartilhados com outras corretoras nem usados para treinar
            inteligência artificial. Quem envia confirma que a corretora tem direito de usar o documento na plataforma.
          </p>

          <h2>Por quanto tempo guardamos</h2>
          <p>
            Enquanto a corretora usar a plataforma. Ao fim do piloto, ou a pedido da corretora, apagamos os documentos e os
            dados dela em até 30 dias. As cópias de segurança são cifradas e se renovam a cada 14 dias, então somem delas nesse
            prazo. Registros de segurança podem ser mantidos pelo tempo que a lei exigir.
          </p>

          <h2>Segurança</h2>
          <p>
            Senhas são guardadas de forma irreversível e ninguém da equipe tem acesso a elas. O acesso usa conexão cifrada, o
            cookie de sessão não é lido por scripts e as cópias de segurança só podem ser abertas com uma chave guardada fora do
            sistema.
          </p>

          <h2>Cookies</h2>
          <p>
            Usamos apenas os cookies necessários para manter você conectado e proteger os formulários. Não usamos cookies de
            publicidade nem ferramentas de rastreamento de terceiros.
          </p>

          <h2>Seus direitos</h2>
          <p>
            Pela LGPD, você pode pedir a confirmação de que tratamos seus dados, acesso, correção, exclusão, portabilidade,
            informação sobre com quem compartilhamos e a revogação de um consentimento. Faça o pedido pelo{" "}
            <Link href="/contato">formulário de contato</Link> ou fale com o administrador da sua corretora. Respondemos em até 15
            dias. Você também pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).
          </p>

          <p>
            Veja também os <Link href="/termos">termos de uso</Link>.
          </p>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
